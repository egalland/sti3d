"""Relevés fictifs de la X2D, sans réseau ni imprimante."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import collector


START = '2026-03-16T08:30:00+00:00'
LATER = '2026-03-16T08:30:05+00:00'


def status():
    def tray(i):
        return dict(id=str(i), tray_color='FFFFFFFF', tray_info_idx='GFA00',
                    tray_type='PLA', tag_uid='0' * 16, tray_uuid='0' * 32)
    trays = [tray(i) for i in range(4)]
    trays[2].update(tag_uid='0123456789ABCDEF', tray_uuid='BA9876543210EFCD' * 2)
    ams = dict(ams=[dict(id='0', tray=trays)], ams_exist_bits='1', tray_exist_bits='f',
               tray_hall_out_bits='0', tray_is_bbl_bits='f', tray_read_done_bits='f',
               tray_reading_bits='0')
    external = [tray(254), tray(255)]
    external[1].update(tray_info_idx='Pabc0123', tray_color='AB1314FF')
    return dict(gcode_state='FINISH', ams=ams, vir_slot=external)


class LiveTrayTests(unittest.TestCase):
    def open(self, path=':memory:'):
        ledger = collector.Ledger(path)
        self.addCleanup(ledger.db.close)
        ledger.state = 'listening'
        return ledger

    def setUp(self):
        self.ledger = self.open()

    def feed(self, data, at=START, restart=False):
        self.ledger.record(data, at, restart)
        return self.ledger.direct().get('trays', [])

    def test_only_live_exposes_allowed_metadata(self):
        source = status()
        rows = self.feed(source)
        self.assertEqual([r['writable'] for r in rows], [True, True, False, True, False, True])
        self.assertEqual(rows[2]['profileId'], 'GFA00')
        self.assertEqual(rows[-1]['profileId'], 'Pabc0123')
        self.assertRegex(rows[2]['tagRef'], r'^[0-9a-f]{32}$')
        self.assertIsNone(rows[-1]['tagRef'])
        self.assertEqual(set(rows[2]), {'slot', 'material', 'color', 'remainingPct',
                                       'at', 'profileId', 'tagRef', 'writable'})
        batch = self.ledger.batch()
        history = batch['inventory']['trays']
        self.assertEqual(set(history[2]), set(rows[2]) - {'tagRef', 'writable'})
        self.assertIsNone(history[-1]['profileId'])
        self.assertNotIn(rows[2]['tagRef'], json.dumps(batch))
        outputs = json.dumps([rows, batch, self.ledger.status()])
        db = '\n'.join(self.ledger.db.iterdump())
        self.assertNotIn(rows[2]['tagRef'], db)
        self.assertNotIn(self.ledger.get('tag_key'), outputs)
        for field in ('tag_uid', 'tray_uuid'):
            identifier = source['ams']['ams'][0]['tray'][2][field]
            self.assertNotIn(identifier.lower(), (outputs + db).lower())
            self.assertNotIn(field, outputs + db)

    def test_tag_is_stable_across_slots_restarts_and_changes_between_pcs(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'local.sqlite3'
            source = status()
            first = self.open(path)
            first.record(source, START)
            ref = first.direct()['trays'][2]['tagRef']
            first.db.close()
            self.assertNotEqual(ref, self.feed(source)[2]['tagRef'])
            self.ledger = self.open(path)
            trays = source['ams']['ams'][0]['tray']
            trays[2]['tray_uuid'] = trays[2]['tray_uuid'].lower()
            trays[2]['id'], trays[0]['id'] = '0', '2'
            self.assertEqual(ref, self.feed(source, LATER, True)[0]['tagRef'])
            self.ledger.db.close()

    def test_incomplete_or_conflicting_chip_and_invalid_profile(self):
        for changes in (dict(tag_uid=None), dict(tray_uuid=''), dict(tag_uid='0'),
                        dict(tag_uid='F' * 16), dict(tray_uuid='8' * 32), dict(tag_uid='1' * 16),
                        dict(tray_info_idx='Pabcdef'), dict(tray_info_idx='Pabc012z'),
                        dict(tray_info_idx='Gabc1'), dict(tray_info_idx=['GFA00']),
                        dict(tray_type='', tray_sub_brands='PLA'), dict(tray_color='00000000')):
            with self.subTest(changes=changes):
                source = status()
                source['ams']['ams'][0]['tray'][3].update(changes)
                source['vir_slot'][1].update(changes)
                rows = self.feed(source)
                self.assertIs(rows[3]['writable'], False)
                self.assertIs(rows[5]['writable'], False)
                if 'tray_info_idx' in changes:
                    self.assertIsNone(rows[3]['profileId'])
                if changes == dict(tag_uid='1' * 16):
                    self.assertRegex(rows[3]['tagRef'], r'^[0-9a-f]{32}$')

    def test_positive_presence_and_completed_rfid_read_required(self):
        for field, value in (('tray_read_done_bits', '7'), ('tray_exist_bits', '7'),
                             ('tray_reading_bits', '1'), ('tray_hall_out_bits', '8'),
                             ('ams_exist_bits', '3'), ('ams_exist_bits', True),
                             ('tray_read_done_bits', 'bad mask'), ('tray_reading_bits', None)):
            with self.subTest(field=field):
                source = status()
                source['ams'][field] = value
                self.assertIs(self.feed(source)[3]['writable'], False)
        self.feed(status())
        rows = self.feed({'ams': {'tray_reading_bits': '8'}}, LATER)
        self.assertFalse(any(row['writable'] for row in rows))
        self.assertFalse(any(row['slot'].startswith('AMS') for row in rows))
        self.assertTrue(self.ledger.direct()['partial'])

    def test_virtual_ids_win_over_array_order_also_on_deltas(self):
        source = status()
        source['vir_slot'].reverse()
        rows = self.feed(source)
        self.assertEqual([(r['slot'], r['color'], r['writable']) for r in rows[-2:]], [
            ('Externe 1', '#FFFFFF', False), ('Externe 2', '#AB1314', True)])
        ext = source['vir_slot'][0]
        for partial in ([ext], ext, [ext, ext]):
            rows = self.feed(dict(vir_slot=partial), LATER)
            self.assertFalse(any(r['writable'] for r in rows))
            self.assertTrue(self.ledger.direct()['partial'])
            self.assertFalse(any(r['slot'] == 'Externe 1' for r in rows))
            if partial != [ext, ext]:
                self.assertEqual(rows[-1]['slot'], 'Externe 2')
        self.assertEqual(self.feed(dict(vir_slot=None), LATER)[-1]['slot'], 'AMS 1 · 4')

    def test_only_fresh_idle_reports_enable_changes(self):
        for phase in ('UNKNOWN', 'RUNNING', 'PAUSE', 'FAILED'):
            self.assertFalse(any(r['writable'] for r in self.feed(dict(status(), gcode_state=phase))))
        with patch.object(collector.time, 'monotonic', return_value=0):
            self.assertTrue(self.feed(dict(status(), gcode_state='IDLE'))[3]['writable'])
        with patch.object(collector.time, 'monotonic', return_value=collector.WRITE_TTL + 1):
            rows = self.feed({'bed_temper': 40}, LATER)
            self.assertEqual(rows[0]['at'], START)
            self.assertFalse(any(r['writable'] for r in rows))
        self.assertEqual(self.feed({'gcode_state': 'IDLE'}, LATER, True), [])
