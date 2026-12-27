"""Association locale X2D sous Windows. Aucun client ni serveur réseau."""

import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import ipaddress
import json
import os
from pathlib import Path, PureWindowsPath
import re
import tempfile


PAIRING_FILE = 'pairing.dpapi'
_NETWORKS = tuple(ipaddress.IPv4Network(s) for s in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))
_MAX_SIZE = 16384
_STATES = {
    'unpaired': 'En attente de l’association',
    'connecting': 'Connexion à la X2D en cours',
    'waiting': 'En attente d’un premier relevé',
    'listening': 'Lecture des états de la X2D',
    'offline': 'X2D indisponible sur le réseau local',
    'auth_error': 'Accès refusé. Vérifie le code LAN.',
    'tls_error': 'Certificat non validé. Vérifie la série, la date et le certificat.',
    'missing_cert': 'Certificat de l’imprimante introuvable sur le PC',
    'storage_error': 'Lecture ou écriture locale impossible',
}


class PairingError(ValueError):
    """Seuls ces messages fixes peuvent être affichés dans la fenêtre."""


def _validate(ip, serial, code, folder=''):
    try:
        address = ipaddress.IPv4Address(ip) if isinstance(ip, str) else None
    except ValueError:
        address = None
    if not address or not any(net.network_address < address < net.broadcast_address for net in _NETWORKS):
        raise PairingError('Indique une adresse IPv4 de ton réseau privé.')
    if not isinstance(serial, str) or not re.fullmatch('[A-Za-z0-9]{8,32}', serial):
        raise PairingError('La série doit contenir 8 à 32 lettres ou chiffres.')
    if not isinstance(code, str) or not re.fullmatch('[A-Za-z0-9]{6,16}', code):
        raise PairingError('Le code LAN doit contenir 6 à 16 lettres ou chiffres.')
    if not isinstance(folder, str) or len(folder) > 1024:
        raise PairingError('Dossier local invalide.')
    if folder:
        path = PureWindowsPath(folder)
        if (not path.is_absolute() or not re.fullmatch('[A-Za-z]:', path.drive)
                or len(path.parts) < 2 or '..' in path.parts
                or re.search(r'[\x00-\x1f<>:"|?*]', folder[2:])):
            raise PairingError('Sélectionne un sous-dossier local de tranchages.')
        folder = str(path)
    return {'ip': str(address), 'serial': serial.upper(), 'code': code, 'folder': folder}


class _Blob(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ctypes.c_void_p)]


def _dpapi(data, *, decrypt=False):
    if os.name != 'nt':
        raise PairingError('La protection des données nécessite Windows.')
    # Current user only. Never permit a prompt or fallback to plaintext.
    crypt = ctypes.WinDLL('crypt32.dll')
    free = ctypes.WinDLL('kernel32.dll').LocalFree
    free.argtypes, free.restype = [ctypes.c_void_p], ctypes.c_void_p
    fn = crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    blob = ctypes.POINTER(_Blob)
    description = ctypes.POINTER(wintypes.LPWSTR) if decrypt else wintypes.LPCWSTR
    fn.argtypes = [blob, description, blob, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, blob]
    fn.restype = wintypes.BOOL
    raw = ctypes.create_string_buffer(data)
    source = _Blob(len(data), ctypes.addressof(raw))
    result = _Blob()
    try:
        if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(result)):
            raise PairingError('Protection Windows indisponible pour ce compte.')
        return ctypes.string_at(result.data, result.size)
    finally:
        ctypes.memset(source.data, 0, source.size)
        if result.data:
            ctypes.memset(result.data, 0, result.size)
            free(result.data)


def _small_file(path):
    with path.open('rb') as stream:
        data = stream.read(_MAX_SIZE + 1)
    if not data or len(data) > _MAX_SIZE:
        raise ValueError
    return data


def load_pairing(home: Path):
    """Un fichier absent, altéré ou inaccessible n'autorise aucune connexion."""
    try:
        data = json.loads(_dpapi(_small_file(home / PAIRING_FILE), decrypt=True))
        if not isinstance(data, dict) or set(data) - {'ip', 'serial', 'code', 'folder'}:
            return None
        return _validate(data.get('ip'), data.get('serial'), data.get('code'), data.get('folder', ''))
    except (ValueError, OSError, RecursionError):
        return None


def save_pairing(home: Path, ip, serial, code, folder=''):
    """Valide et chiffre avant toute écriture, puis remplace le fichier en bloc."""
    values = _validate(ip, serial, code, folder)
    tmp = None
    try:
        if values['folder']:
            root = PureWindowsPath(values['folder']).anchor
            if os.name != 'nt' or ctypes.WinDLL('kernel32.dll').GetDriveTypeW(root) not in (2, 3):
                raise PairingError('Choisis un dossier sur un disque local.')
        protected = _dpapi(json.dumps(values, ensure_ascii=False).encode('utf-8'))
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        with tempfile.NamedTemporaryFile(dir=home, prefix='.pairing-', delete=False) as handle:
            tmp = Path(handle.name)
            handle.write(protected)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, home / PAIRING_FILE)
        tmp = None
    except OSError:
        raise PairingError('Enregistrement impossible sur ce PC. Réessaie dans un instant.') from None
    finally:
        if tmp is not None:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass


def _instant(value):
    if isinstance(value, str) and len(value) <= 40:
        try:
            stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if stamp.tzinfo:
                return stamp.astimezone()
        except (ValueError, OverflowError, OSError):
            pass
    return None


def _status(home):
    """Afficher des chaînes locales et des dates reformatées, jamais le contenu brut."""
    try:
        data = json.loads(_small_file(home / 'status.json'))
        if not isinstance(data, dict) or not isinstance(data.get('state'), str):
            raise ValueError
        state = _STATES.get(data['state'])
        updated = _instant(data.get('updated'))
        pending = data.get('pending')
        if not state or not updated or type(pending) is not int or not 0 <= pending <= 10**9:
            raise ValueError
    except (ValueError, RecursionError, OSError):
        return 'État de l’agent indisponible', 'En attente d’un relevé local.'
    age = (datetime.now(timezone.utc) - updated).total_seconds()
    if age < -5 or age > 90:
        state = 'État de l’agent à vérifier'

    def when(key):
        stamp = _instant(data.get(key))
        return stamp.strftime('%d/%m à %H:%M') if stamp else '—'

    return state, (
        f'Mise à jour du {updated:%d/%m à %H:%M:%S}   ·   En attente de synchronisation  {pending}\n'
        f'Dernier relevé  {when("lastReport")}   ·   Dernière synchro  {when("lastSync")}'
    )


def prefill(home):
    """Proposition locale brève, uniquement avant la toute première association."""
    import time
    try:
        if (home / PAIRING_FILE).exists():
            return None
        at, ip, serial = json.loads(_dpapi(_small_file(home / 'prefill.dpapi'), decrypt=True))
        if not (0 <= time.time()-at < 7200) or not re.fullmatch('20P[A-Z0-9]{9,17}',serial):
            return None
        address=ipaddress.IPv4Address(ip)
        if str(address)==ip and any(address in net for net in _NETWORKS):
            return ip,serial
    except (ValueError,TypeError,OSError,RecursionError):
        pass
    return None


def run_ui(home: Path):
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    root = tk.Tk()
    root.title('Strate 3D · Association locale')
    root.configure(background='#ffffff')
    root.resizable(False, False)
    root.report_callback_exception = lambda *_: messagebox.showerror(
        'Strate 3D', 'Opération locale impossible. Vérifie les informations saisies.', parent=root)
    paper, ink, muted, accent = '#ffffff', '#17181b', '#505761', '#bc350d'
    panel = tk.Frame(root, background=paper, padx=24, pady=18)
    panel.pack(fill='both', expand=True)
    width = round(root.winfo_fpixels('1i') * 5.5)

    def text(value, *, size=10, bold=False, color=ink, gap=4):
        item = tk.Label(panel, text=value, anchor='w', justify='left', wraplength=width,
                        font=('Segoe UI', size, 'bold' if bold else 'normal'), bg=paper, fg=color)
        item.pack(fill='x', pady=(gap, 0))
        return item

    text('STRATE  3D    /    X2D', color=accent, bold=True, gap=0)
    text('Association locale', size=18, bold=True)
    text('Recopie les informations de la X2D. Ne change aucun réglage de l’imprimante. '
         'Ces trois valeurs restent masquées et sont enregistrées sur ce PC sous ton compte Windows.', color=muted)
    entries = []
    for label in ('Adresse IPv4 privée', 'Numéro de série', 'Code d’accès LAN'):
        text(label, bold=True, gap=9)
        field = ttk.Entry(panel, show='•', font=('Segoe UI', 11), exportselection=False)
        field.pack(fill='x', pady=(2, 0), ipady=3)
        field.bind('<<Copy>>', lambda _: 'break')
        field.bind('<<Cut>>', lambda _: 'break')
        entries.append(field)

    proposal=prefill(home)
    if proposal:
        for field,value in zip(entries,proposal):
            field.insert(0,value)
        text('X2D reconnue par certificat · IPv4 et série préremplies. Saisis seulement le code LAN.',color='#176343',bold=True)

    folder = ''
    text('Tranchages récents · facultatif', bold=True, gap=9)
    text('L’agent peut rapprocher les fichiers .gcode.3mf et .gcode dans un dossier choisi. '
         'Sans sélection, aucun dossier ne sera parcouru.', color=muted)
    options = ttk.Frame(panel)
    options.pack(fill='x', pady=(5, 0))

    def choose():
        nonlocal folder
        chosen = filedialog.askdirectory(parent=root, title='Dossier local des tranchages', mustexist=True)
        if chosen:
            folder = chosen
            pick.configure(text='Dossier choisi · Modifier')
            reset.configure(state='normal')

    def clear_folder():
        nonlocal folder
        folder = ''
        pick.configure(text='Choisir un dossier')
        reset.configure(state='disabled')

    pick = ttk.Button(options, text='Choisir un dossier', command=choose)
    pick.pack(side='left')
    reset = ttk.Button(options, text='Retirer le dossier', command=clear_folder, state='disabled')
    reset.pack(side='left', padx=6)
    message = text('', color=accent, bold=True, gap=9)

    def close():
        for field in entries:
            field.delete(0, 'end')
        root.destroy()

    def forget():
        if not messagebox.askyesno('Supprimer l’association locale ?',
                                   'Seule l’association de ce PC sera supprimée. Le journal et les fichiers seront conservés.',
                                   parent=root, default='no'):
            return
        try:
            (home / PAIRING_FILE).unlink(missing_ok=True)
        except OSError:
            message.configure(text='Suppression impossible. Réessaie dans un instant.', fg=accent)
            return
        close()

    def submit():
        try:
            save_pairing(home, *(field.get() for field in entries), folder=folder)
        except PairingError as exc:
            message.configure(text=str(exc), fg=accent)
            return
        for field in entries:
            field.delete(0, 'end')
        clear_folder()
        remove.configure(state='normal')
        message.configure(text='Association enregistrée sur ce PC.', fg='#176343')
        try:
            (home / 'prefill.dpapi').unlink(missing_ok=True)
        except OSError:
            pass

    controls = ttk.Frame(panel)
    controls.pack(fill='x', pady=(5, 12))
    ttk.Button(controls, text='Enregistrer', command=submit).pack(side='left')
    remove = ttk.Button(controls, text='Supprimer l’association', command=forget)
    remove.pack(side='left', padx=6)
    if not (home / PAIRING_FILE).is_file():
        remove.configure(state='disabled')
    else:
        message.configure(text='Une association existe. Enregistrer la remplacera.', fg=muted)
    ttk.Button(controls, text='Fermer', command=close).pack(side='right')
    ttk.Separator(panel).pack(fill='x')
    status = text('', bold=True, gap=10)
    details = text('', color=muted)
    text('Le journal est conservé sur ce PC. La synchronisation nécessite une session '
         'propriétaire et le relais Strate 3D dans le navigateur.', color=muted, gap=9)

    def refresh():
        state, detail = _status(home)
        status.configure(text=state)
        details.configure(text=detail)
        root.after(3000, refresh)

    root.protocol('WM_DELETE_WINDOW', close)
    root.bind('<Escape>', lambda _: close())
    entries[2 if proposal else 0].focus_set()
    root.lift()
    root.attributes('-topmost',True)
    root.after(1000,lambda:root.attributes('-topmost',False))
    refresh()
    root.mainloop()


if __name__ == '__main__':
    run_ui(Path(os.environ['LOCALAPPDATA']) / 'Strate3D')
