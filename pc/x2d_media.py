"""Médias de la X2D en lecture seule. Python 3.13 et agent Strate 3D installé.

Le tunnel local utilise le certificat Bambu Studio et l'association Windows
de l'agent. Aucune commande de pilotage ou de modification du stockage.
"""
from contextlib import contextmanager
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import socket
import ssl
import struct
import time


MAX_VIDEO = 90 * 1024 * 1024
_HEADER = struct.Struct('<IIII')
_MOVIES = ('/userdata/media/timelapse/', '/media/usb0/timelapse/')
_HISTORY = '/userdata/model/history/'
_PNG = b'\x89PNG\r\n\x1a\n'


def _pairing(home):
    # Même validation locale et même protection Windows que le collecteur.
    spec = importlib.util.spec_from_file_location('strate_pairing', home / 'app' / 'pairing.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    config = module.load_pairing(home)
    if not config or len(config['code']) != 8:
        raise PermissionError('Association X2D indisponible')
    return config


@contextmanager
def connect(home):
    home = Path(home)
    if (home / 'disabled').exists():
        raise PermissionError('Collecteur désactivé')
    config = _pairing(home)
    cert = Path(os.environ['ProgramFiles']) / 'Bambu Studio/resources/cert/printer.cer'
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_verify_locations(cafile=str(cert))

    # Certains micrologiciels omettent l'intermédiaire sur le port des fichiers.
    # Le port FTPS donne la chaîne complète, sans authentification applicative.
    with socket.create_connection((config['ip'], 990), timeout=10) as raw:
        with ctx.wrap_socket(raw, server_hostname=config['serial']) as ftp:
            leaf = ftp.getpeercert(binary_form=True)
            chain = ftp.get_verified_chain()
    for intermediate in chain[1:-1]:
        ctx.load_verify_locations(cadata=ssl.DER_cert_to_PEM_cert(intermediate))

    with socket.create_connection((config['ip'], 6000), timeout=12) as raw:
        with ctx.wrap_socket(raw, server_hostname=config['serial']) as sock:
            if not leaf or sock.getpeercert(binary_form=True) != leaf:
                raise ssl.SSLError('Certificats X2D différents')
            channel = _Channel(sock)
            channel._login(config['code'])
            yield channel


def _entry(item, prefixes, suffix):
    if not isinstance(item, dict):
        return False
    name = item.get('name')
    return (isinstance(name, str) and 1 <= len(name) <= 255
            and name.lower().endswith(suffix)
            and not re.search(r'[\\/#\x00-\x1f]', name)
            and any(item.get('path') == prefix + name for prefix in prefixes)
            and type(item.get('size')) is int and item['size'] > 0
            and type(item.get('time')) is int and item['time'] > 0)


def _complete(item):
    return (_entry(item, _MOVIES, '.mp4')
            and type(item.get('duration_ms')) is int and item['duration_ms'] > 0
            and item['time'] <= time.time() - 60)


class _Channel:
    def __init__(self, sock):
        self._sock = sock
        self._sequence = secrets.randbits(30)
        self._request = 0

    def _read(self, size):
        data = bytearray()
        while len(data) < size:
            block = self._sock.recv(size - len(data))
            if not block:
                raise EOFError('Canal X2D fermé')
            data.extend(block)
        return bytes(data)

    def _send(self, channel, data):
        self._sequence += 1
        magic = 0x0100013f | (channel << 16)
        self._sock.sendall(_HEADER.pack(len(data), magic, self._sequence, 0) + data)

    def _receive(self, channel):
        length, magic, _, _ = _HEADER.unpack(self._read(_HEADER.size))
        # Le dernier octet du marqueur varie sur les réponses de la X2D.
        if (magic & 0xFFFFFF) != (0x013f | (channel << 16)) or length > 4_000_000:
            raise ValueError('Trame X2D invalide')
        return self._read(length)

    def _login(self, code):
        self._send(1, struct.pack('<8s8s', b'bblp', code.encode('ascii')))
        if self._receive(1) != bytes(4):
            raise PermissionError('Accès aux médias refusé')
        request = dict(t_av=1, mtype=12289, peer_t=3, pid=secrets.token_hex(4), ver='1.0.0')
        self._send(2, json.dumps(dict(sequence=0, mtype=12291, req=request)).encode())
        answer = json.loads(self._receive(2))
        if answer.get('mtype') != 12291 or answer.get('result') != 0:
            raise PermissionError('Médias indisponibles')

    def _exchange(self, command, **request):
        if command not in (1, 2, 4):
            raise ValueError('Lecture uniquement')
        self._request += 1
        body = dict(mtype=12289, cmdtype=command, sequence=self._request, req=request)
        self._send(2, json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode())
        skipped = 0
        for _ in range(8192):
            meta, _, chunk = self._receive(2).partition(b'\n\n')
            res = json.loads(meta)
            if (res.get('cmdtype'), res.get('sequence')) != (command, self._request):
                skipped += 1
                if skipped > 16:
                    raise ValueError('Réponse X2D inattendue')
                continue
            result = res.get('result')
            if result == 17 and command == 1 and request['storage'] == 'external':
                return  # Pas de clé USB.
            if result not in (0, 1) or not isinstance(res.get('reply'), dict):
                raise OSError('Lecture X2D indisponible')
            yield res['reply'], chunk, result == 0
            if result == 0:
                return
        raise ValueError('Réponse X2D trop longue')

    def _list(self, kind, storage):
        rows = []
        for reply, _, _ in self._exchange(1, api_version=2, notify='DETAIL', type=kind, storage=storage):
            batch = reply.get('file_lists')
            if not isinstance(batch, list) or len(rows) + len(batch) > 5000:
                raise ValueError('Catalogue X2D invalide')
            rows.extend(batch)
        return rows

    def timelapses(self):
        seen, result = set(), []
        for storage in ('internal', 'external'):
            for item in self._list('timelapse', storage):
                if not _complete(item):
                    continue
                identity = (item['time'], item['name'], item['size'])
                if identity not in seen:
                    seen.add(identity)
                    result.append(item)
        return sorted(result, key=lambda x: x['time'], reverse=True)

    def models(self):
        return [item for item in self._list('model', 'emmc')
                if _entry(item, (_HISTORY,), '.gcode.3mf')]

    def _image(self, path, signature):
        for reply, chunk, last in self._exchange(2, paths=[path]):
            if (not last or reply.get('path') != path or reply.get('size') != len(chunk)
                    or len(chunk) > 262144 or not chunk.startswith(signature)):
                raise ValueError('Miniature X2D invalide')
            return chunk
        raise OSError('Miniature X2D absente')

    def thumbnail(self, item):
        if not _complete(item):
            raise ValueError('Timelapse non disponible')
        return self._image(item['path'] + '#thumbnail', b'\xff\xd8\xff')

    def plate(self, model, number):
        if (not _entry(model, (_HISTORY,), '.gcode.3mf')
                or type(number) is not int or not 1 <= number <= 999):
            raise ValueError('Plateau invalide')
        return self._image(model['path'] + f'#Metadata/plate_{number}.png', _PNG)

    def download(self, item, *, active=None):
        """MP4 complet. active() peut interrompre la copie en fermant la session."""
        if not _complete(item) or item['size'] > MAX_VIDEO:
            raise ValueError('Timelapse indisponible ou trop volumineux')
        start = check = time.monotonic()
        result = bytearray()
        checksum = hashlib.md5(usedforsecurity=False)  # Somme de transfert du micrologiciel.
        for reply, chunk, last in self._exchange(4, path=item['path'], offset=0):
            if (reply.get('total') != item['size'] or reply.get('offset') != len(result)
                    or reply.get('size') != len(chunk) or len(result) + len(chunk) > item['size']):
                raise ValueError('Fragment vidéo invalide')
            result.extend(chunk)
            checksum.update(chunk)
            # Une seule lecture, débit moyen borné pour préserver le suivi en direct.
            now = time.monotonic()
            if now >= check and active is not None:
                if not active():
                    raise InterruptedError('Copie interrompue')
                check = now + 1
            delay = start + len(result) / (1.25 * 1024 * 1024) - now
            if delay > 0:
                time.sleep(delay)
            if last:
                expected = reply.get('file_md5')
                if (len(result) != item['size'] or result[4:8] != b'ftyp'
                        or not isinstance(expected, str) or expected.lower() != checksum.hexdigest()):
                    raise ValueError('Timelapse incomplet ou modifié')
                return bytes(result)
        raise OSError('Timelapse manquant')
