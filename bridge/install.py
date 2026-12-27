"""Strate 3D · installation locale du suivi X2D pour l'utilisateur Windows courant."""

import argparse
import ctypes
from pathlib import Path
import json
import os
import subprocess
import sys
import uuid


FILES = ('agent.py', 'tracking.py', 'pairing.py', 'slicer.py', 'collector.py', 'owner.py', 'discovery.py', 'install.py')
MENU = {
    'Associer la X2D': ('pairing.py',),
    'Démarrer le suivi': ('collector.py',),
    'Désactiver le suivi': ('install.py', '--disable'),
    'Activer le suivi': ('install.py', '--enable'),
}
STARTUP_NAME = 'Strate 3D - Suivi X2D.lnk'

# La commande reste constante. Les chemins passent en JSON par l'entrée standard.
_SHORTCUTS = r"""
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$items = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
foreach ($item in $items) {
    $link = $shell.CreateShortcut($item.path)
    $link.TargetPath = $item.exe
    $link.Arguments = $item.arguments
    $link.WorkingDirectory = $item.directory
    $link.Description = $item.description
    $link.Save()
}
"""


def _folder(csidl):
    """Emplacements personnels du menu Démarrer, y compris les dossiers redirigés."""
    buffer = ctypes.create_unicode_buffer(260)
    if ctypes.WinDLL('shell32.dll').SHGetFolderPathW(None, csidl, None, 0, buffer) != 0:
        raise OSError('Menu Démarrer indisponible.')
    return Path(buffer.value)


def _command(pythonw, app, script, *options):
    return [str(pythonw), '-I', '-B', str(app / script), *options]


def _links(pythonw, app, items):
    # En cas d'échec de création, ne pas remplacer les anciens raccourcis.
    staged = []
    records = []
    for destination, args in items:
        destination.parent.mkdir(exist_ok=True, parents=True)
        tmp = destination.with_name('.strate-' + uuid.uuid4().hex + '.lnk')
        staged.append((tmp, destination))
        cmd = _command(pythonw, app, *args)
        records.append(dict(path=str(tmp), exe=cmd[0], arguments=subprocess.list2cmdline(cmd[1:]),
                            directory=str(app), description='Strate 3D · ' + destination.stem))
    shell = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    try:
        subprocess.run(
            [str(shell), '-NoProfile', '-NonInteractive', '-Command', _SHORTCUTS],
            input=json.dumps(records, ensure_ascii=True).encode('ascii'),
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True,
            creationflags=subprocess.CREATE_NO_WINDOW, timeout=30,
        )
        if not all(tmp.is_file() and tmp.stat().st_size for tmp, _ in staged):
            raise OSError('Création de raccourcis incomplète.')
        for tmp, destination in staged:
            os.replace(tmp, destination)
    finally:
        for tmp, _ in staged:
            tmp.unlink(missing_ok=True)


def _copy(source, app):
    # Lire la liste entière avant de toucher à une éventuelle version installée.
    code = {name: (source / name).read_bytes() for name in FILES}
    for name, data in code.items():
        compile(data, name, 'exec')
    if source.resolve() == app.resolve():
        return
    app.mkdir(parents=True, exist_ok=True)
    for name, data in code.items():
        tmp = app / ('.install-' + uuid.uuid4().hex + '.tmp')
        try:
            tmp.write_bytes(data)
            os.replace(tmp, app / name)
        finally:
            tmp.unlink(missing_ok=True)


def configure(action, source, home, menu, startup, pythonw):
    app = home / 'app'
    marker = home / 'disabled'
    login = startup / STARTUP_NAME
    if action == 'disable':
        home.mkdir(parents=True, exist_ok=True)
        marker.touch(exist_ok=True)
        login.unlink(missing_ok=True)
        return
    if action not in ('install', 'enable'):
        raise ValueError('Opération inconnue.')
    if not pythonw.is_file():
        raise OSError('Python sans console introuvable.')
    shortcuts = []
    if action == 'install':
        _copy(source, app)
        shortcuts.extend((menu / 'Strate 3D' / (name + '.lnk'), args) for name, args in MENU.items())
    elif not all((app / name).is_file() for name in FILES):
        raise OSError('Installation à compléter.')
    shortcuts.append((login, ('collector.py',)))
    _links(pythonw, app, shortcuts)
    marker.unlink(missing_ok=True)
    # collector.py assure lui-même l'unicité de l'instance par utilisateur.
    subprocess.Popen(_command(pythonw, app, 'collector.py'), cwd=app,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     creationflags=subprocess.CREATE_NO_WINDOW)


def main(argv=None):
    parser = argparse.ArgumentParser(description='Installer ou gérer le suivi local Strate 3D.')
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--disable', action='store_const', const='disable', dest='action',
                       help='Arrêter le suivi et retirer le démarrage automatique.')
    group.add_argument('--enable', action='store_const', const='enable', dest='action',
                       help='Réactiver le suivi et le démarrage automatique.')
    parser.set_defaults(action='install')
    action = parser.parse_args(argv).action
    if os.name != 'nt' or sys.version_info[:2] != (3, 13):
        parser.error('Utilise Python 3.13 sous Windows.')
    try:
        configure(action, Path(__file__).resolve().parent, Path(os.environ['LOCALAPPDATA']) / 'Strate3D',
                  _folder(2), _folder(7), Path(sys.executable).with_name('pythonw.exe'))
    except (OSError, KeyError, SyntaxError, subprocess.SubprocessError):
        if sys.stderr:
            print('Opération incomplète. Vérifie les fichiers Python et le menu Démarrer du compte.', file=sys.stderr)
        return 1
    if sys.stdout:
        print('Suivi local désactivé.' if action == 'disable' else 'Démarrage du suivi local demandé.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
