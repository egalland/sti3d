"""Tests hors ligne dans des dossiers temporaires. Aucun accès à une imprimante."""

from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import pairing


IP, SERIAL, CODE = '10.20.30.40', 'fictive0042', 'TestX2d8'


class PairingTests(unittest.TestCase):
    def setUp(self):
        private = tempfile.TemporaryDirectory()
        self.addCleanup(private.cleanup)
        self.home = Path(private.name)
        self.file = self.home / pairing.PAIRING_FILE

    def test_strict_validation_without_echo(self):
        good = {'ip': IP, 'serial': SERIAL, 'code': CODE}
        for ip in (IP, '172.16.0.1', '172.31.255.250', '10.0.0.1'):
            self.assertEqual(pairing._validate(ip, SERIAL, CODE)['ip'], ip)
        for key, values in {
            'ip': ['127.0.0.1', '169.254.1.1', '172.32.0.1', '192.168.001.2', '::1',
                   '10.0.0.0', '192.168.255.255', 'example.invalid', '8.8.8.8', None, 123],
            'serial': ['TEST', 'A' * 33, 'FICTIVE#001', 'ÜNICODE12345', 'FICTIVE1\n'],
            'code': ['', '12345', 'A' * 17, 'Fiction!', 'CODE ABC', 'CODEABC\n'],
            'folder': ['.', r'..\secret', r'C:\..\secret', r'\\server\secret', 'C:/', 'C:/dir:secret']
        }.items():
            for value in values:
                with self.subTest(key=key), self.assertRaises(pairing.PairingError) as error:
                    pairing.save_pairing(self.home, **{**good, key: value})
                for secret in (IP, SERIAL, CODE, str(value)):
                    if len(secret) >= 4:
                        self.assertNotIn(secret, str(error.exception))
        self.assertFalse(any(self.home.iterdir()))

    def test_unavailable_or_damaged(self):
        self.assertIsNone(pairing.load_pairing(self.home))
        for payload in (b'', b'x' * 20000, json.dumps({'ip': IP, 'serial': SERIAL, 'code': CODE}).encode()):
            self.file.write_bytes(payload)
            self.assertIsNone(pairing.load_pairing(self.home))

    def test_no_cleartext_fallback(self):
        with patch.object(pairing, '_dpapi', side_effect=OSError(CODE)):
            with self.assertRaises(pairing.PairingError) as error:
                pairing.save_pairing(self.home, IP, SERIAL, CODE)
        self.assertNotIn(CODE, str(error.exception))
        self.assertFalse(any(self.home.iterdir()))

    @unittest.skipUnless(os.name == 'nt', 'DPAPI Windows')
    def test_user_roundtrip(self):
        pairing.save_pairing(self.home, IP, SERIAL, CODE)
        self.assertEqual(pairing.load_pairing(self.home),
                         dict(ip=IP, serial=SERIAL.upper(), code=CODE, folder=''))
        folder = self.home / 'Découpe'
        folder.mkdir()
        pairing.save_pairing(self.home, IP, SERIAL, CODE, str(folder))
        self.assertEqual(pairing.load_pairing(self.home)['folder'], str(folder))
        data = self.file.read_bytes()
        for secret in (IP, SERIAL.upper(), CODE, str(folder)):
            self.assertNotIn(secret.encode(), data)
        self.file.write_bytes(data[:len(data)//2])
        self.assertIsNone(pairing.load_pairing(self.home))

    @unittest.skipUnless(os.name == 'nt', 'DPAPI Windows')
    def test_failed_replace_preserves_previous(self):
        pairing.save_pairing(self.home, IP, SERIAL, CODE)
        old = self.file.read_bytes()
        with patch.object(pairing.os, 'replace', side_effect=OSError(SERIAL)):
            with self.assertRaises(pairing.PairingError) as error:
                pairing.save_pairing(self.home, IP, SERIAL, 'Fictive000')
        self.assertNotIn(SERIAL, str(error.exception))
        self.assertEqual(list(self.home.iterdir()), [self.file])
        self.assertEqual(self.file.read_bytes(), old)

    def test_only_known_status_and_dates(self):
        now = datetime.now(timezone.utc)
        path = self.home / 'status.json'
        def display(**fields):
            payload = dict(state='listening', pending=4, updated=now.isoformat(),
                           lastSync=None, lastReport=now.isoformat(), detail=CODE)
            path.write_text(json.dumps({**payload, **fields}), encoding='utf-8')
            state, details = pairing._status(self.home)
            self.assertNotIn(CODE, state + details)
            return state
        self.assertIn('Lecture', display())
        self.assertIn('vérifier', display(updated=(now - timedelta(minutes=10)).isoformat()))
        self.assertIn('indisponible', display(state=CODE))
        self.assertIn('indisponible', display(pending=CODE))
        self.assertIn('Lecture', display(lastReport=CODE))


if __name__ == '__main__':
    unittest.main()
