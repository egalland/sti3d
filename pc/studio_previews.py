"""Vignettes de plateaux du cache Bambu Studio, en lecture seule et hors ligne.

Le format de cache WebView2 peut changer. Une absence n'indique jamais qu'un
travail a été supprimé. Last-Modified date le dépôt du plateau, pas sa fin.
"""
import email.utils
import hashlib
import os
from pathlib import Path
import re
import struct
import zlib

_HEADER = 8192
_BLOCK = {10: 256, 11: 1024, 12: 4096}
_PLATE = re.compile(
    rb'https://(?:or-cloud-model-prod\.s3\.us-west-2\.amazonaws\.com|makerworld\.bblmw\.com)/'
    rb'(?:[^?\x00\s]*/)?plate_([1-9]\d{0,2})\.png(?:\?|$)'
)
_MODIFIED = re.compile(rb'(?:^|[\x00\n])last-modified: *([^\x00\r\n]{1,64})[\x00\r\n]', re.I)


def _linked(path):
    return path.is_symlink() or getattr(path, 'is_junction', lambda: False)()


def _shared(path):
    """Permettre au Studio ouvert d'écrire, remplacer ou effacer son cache."""
    import ctypes as c
    import ctypes.wintypes as w
    import msvcrt
    open_file = c.WinDLL('kernel32', use_last_error=True).CreateFileW
    open_file.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, w.LPVOID, w.DWORD, w.DWORD, w.HANDLE]
    open_file.restype = w.HANDLE
    handle = open_file(str(path), 0x80000000, 7, None, 3, 128, None)
    if handle == c.c_void_p(-1).value:
        raise OSError()
    try:
        fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except OSError:
        c.windll.kernel32.CloseHandle(w.HANDLE(handle))
        raise
    return os.fdopen(fd, 'rb')


def _read(path, offset, n):
    if _linked(path) or not path.is_file():
        return b''
    with (_shared(path) if os.name == 'nt' else path.open('rb')) as stream:
        stream.seek(offset)
        return stream.read(n)


def _body(folder, pos, size):
    kind = pos >> 28
    if kind == 8:  # Fichier externe du cache, sans nom issu du contenu.
        return _read(folder / f'f_{pos & 0x0FFFFFFF:06x}', 0, size)
    block = _BLOCK.get(kind)
    if not block or size > block * (1 + ((pos >> 24) & 3)):
        return b''
    file = folder / f'data_{(pos >> 16) & 255}'
    return _read(file, _HEADER + block * (pos & 65535), size)


def _png(data):
    # Format produit par Studio. Ne conserver ni texte, ni EXIF, ni autre
    # bloc auxiliaire. Vérifier les CRC avant de transférer une image.
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        return False
    offset, pixels = 8, False
    while offset + 12 <= len(data):
        size, kind = struct.unpack_from('>I4s', data, offset)
        end = offset + size + 8
        if end + 4 > len(data) or zlib.crc32(data[offset + 4:end]) != struct.unpack_from('>I', data, end)[0]:
            return False
        if offset == 8:
            if kind != b'IHDR' or data[16:end] != struct.pack('>IIBBBBB', 512, 512, 8, 6, 0, 0, 0):
                return False
        elif kind == b'IEND':
            return pixels and size == 0 and end + 4 == len(data)
        elif kind == b'IDAT' and size:
            pixels = True
        else:
            return False
        offset = end + 4
    return False


def _scan(folder):
    index = _read(folder / 'data_1', 0, 24 * 1024 * 1024)
    for i in range(_HEADER, len(index) - 96, 256):
        length = struct.unpack_from('<I', index, i + 32)[0]
        if not 0 < length <= 928 or i + 96 + length > len(index):
            continue
        key = index[i + 96:i + 96 + length]
        # Le préfixe WebView2 varie. N'interpréter que le chemin du plateau,
        # sans conserver ni transmettre les paramètres de la requête.
        match = _PLATE.fullmatch(key.partition(b'?')[0].split(b' ')[-1])
        if not match:
            continue
        meta_n, n = struct.unpack_from('<II', index, i + 40)
        meta_pos, pos = struct.unpack_from('<II', index, i + 56)
        if not 0 < meta_n <= 65536 or not 0 < n <= 2 * 1024 * 1024:
            continue
        try:
            meta = _body(folder, meta_pos, meta_n)
            last = _MODIFIED.search(meta)
            if not last or len(meta) != meta_n:
                continue
            stamp = email.utils.parsedate_to_datetime(last[1].decode('ascii'))
            if not stamp.tzinfo:
                continue
            data = _body(folder, pos, n)
            if len(data) == n and _png(data):
                yield int(stamp.timestamp()), match[1].decode('ascii'), data
        except (OSError, ValueError, OverflowError, TypeError):
            continue


def candidates(root=None):
    """Produit (secondes Unix, numéro de plateau en texte, octets PNG)."""
    if root is None:
        if not os.environ.get('LOCALAPPDATA'):
            return
        root = Path(os.environ['LOCALAPPDATA']) / 'BambuStudio' / 'WebView2Cache'
    root = Path(root)
    if not root.is_dir() or _linked(root) or _linked(root.parent):
        return
    seen = set()
    for folder in root.glob('*/EBWebView/Default/Cache/Cache_Data'):
        try:
            if any(_linked(p) for p in (folder, *folder.parents[:4])):
                continue
            for stamp, plate, data in _scan(folder):
                key = stamp, plate, hashlib.sha256(data).digest()
                if key not in seen:
                    seen.add(key)
                    yield stamp, plate, data
        except OSError:
            continue
