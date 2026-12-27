from unittest import TestCase
import hashlib
import json
import tempfile
from pathlib import Path
import collector

class HistoryTests(TestCase):
    def test_device_binding_and_startup(self):
        with tempfile.TemporaryDirectory() as d:
            db=collector.Ledger(Path(d)/'jobs.db')
            try:
                self.assertNotIn('history',db.batch())
                db.bind_history('FICTIVE00001')
                info=db.batch()['history']
                self.assertEqual(info['proof'],hashlib.sha256((info['nonce']+'|FICTIVE00001').encode()).hexdigest())
                self.assertNotIn('FICTIVE00001',json.dumps(db.batch()))
                self.assertFalse(db.open_history(50))
                db.history_option(True)
                self.assertFalse(db.open_history(50))
                db.history_seen=0
                self.assertTrue(db.open_history(50))
                self.assertFalse(db.open_history(51))
                db.history_option(False)
                self.assertFalse(db.open_history(52))
                db.bind_history(None)
                self.assertNotIn('history',db.batch())
            finally: db.db.close()

    def test_boot_wakes_only_armed_profiles(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/'jobs.db'
            a=collector.Ledger(path)
            a.bind_history('FICTIVE00001')
            a.history_option(True)
            nonce=a.batch()['history']['nonce']
            a.db.close()
            b=collector.Ledger(path)
            try:
                b.bind_history('FICTIVE00001')
                self.assertNotEqual(b.batch()['history']['nonce'],nonce)
                self.assertFalse(b.open_history(4))
                self.assertTrue(b.open_history(50))
            finally: b.db.close()
