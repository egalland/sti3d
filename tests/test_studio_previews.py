"""Données synthétiques, sans accès à Bambu Studio, à la machine ni au réseau."""
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'pc'))
from studio_previews import candidates


def chunk(name, body):
    return struct.pack('>I', len(body)) + name + body + struct.pack('>I', zlib.crc32(name + body))


PNG = (b'\x89PNG\r\n\x1a\n'
       + chunk(b'IHDR', struct.pack('>IIBBBBB', 512, 512, 8, 6, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(bytes(512 * (1 + 4 * 512))))
       + chunk(b'IEND', b''))
KEY = b'cache https://makerworld.bblmw.com/test/plate_2.png?example=1'
META = b'HTTP/1.1 200 OK\0Last-Modified: Wed, 01 Jan 2025 12:00:00 GMT\0'


class StudioPreviewsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folder = self.root / 'fake/EBWebView/Default/Cache/Cache_Data'
        self.folder.mkdir(parents=True)

    def cache(self, key=KEY, meta=META, data=PNG, external=True):
        entry = bytearray(256)
        entry[96:96 + len(key)] = key
        struct.pack_into('<I', entry, 32, len(key))
        struct.pack_into('<II', entry, 40, len(meta), len(data))
        struct.pack_into('<II', entry, 56, 0xA0020000, 0x80000001 if external else 0xC0030000)
        (self.folder / 'data_1').write_bytes(bytes(8192) + entry * 2)
        (self.folder / 'data_2').write_bytes(bytes(8192) + meta)
        if external:
            (self.folder / 'f_000001').write_bytes(data)
        else:
            (self.folder / 'data_3').write_bytes(bytes(8192) + data)
        return list(candidates(self.root))

    def test_external_deduplicated(self):
        self.assertEqual(self.cache(), [(1735732800, '2', PNG)])

    def test_internal(self):
        alt = KEY.replace(b'makerworld.bblmw.com', b'or-cloud-model-prod.s3.us-west-2.amazonaws.com')
        self.assertEqual(self.cache(alt.replace(b'_2.', b'_12.'), external=False), [(1735732800, '12', PNG)])

    def test_reject_other_origins_and_plate_names(self):
        for key in (KEY.replace(b'.com/', b'.com.example/'), KEY.replace(b'https:', b'http:'),
                    KEY.replace(b'_2.', b'_0.'), KEY.replace(b'plate_', b'snapshot_'),
                    b'https://example.invalid/?redirect=' + KEY):
            self.assertEqual(self.cache(key), [])

    def test_dates(self):
        for meta in (b'', META.replace(b'Last-Modified', b'Date'), META.replace(b' GMT', b'')):
            self.assertEqual(self.cache(meta=meta), [])

    def test_reject_metadata_and_corrupt_files(self):
        for data in (PNG[:-1], PNG + b'extra', PNG[:45] + b'X' + PNG[46:],
                     PNG[:33] + chunk(b'tEXt', b'example\0test') + PNG[33:]):
            self.assertEqual(self.cache(data=data), [])

    def test_missing_files(self):
        self.assertEqual(list(candidates(self.root)), [])
        self.cache()
        (self.folder / 'f_000001').unlink()
        self.assertEqual(list(candidates(self.root)), [])


if __name__ == '__main__':
    unittest.main()
