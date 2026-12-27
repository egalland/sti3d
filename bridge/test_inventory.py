"""Relevés AMS et externes, exclusivement en mémoire, sans réseau ni imprimante."""
import json
import unittest
from unittest.mock import patch

import collector


START = '2026-12-20T10:41:08+00:00'
LATER = '2026-12-20T10:41:18+00:00'


def report():
    return {
        'gcode_state': 'IDLE',
        'ams': {'ams': [{'id': '0', 'sn': 'private', 'tray': [
            {'id': str(i), 'tray_type': 'PLA', 'tray_color': 'FFAABBFF', 'remain': str(i * 20),
             'tray_info_idx': 'GFA00', 'tag_uid': 'private', 'tray_uuid': 'private'}
            for i in range(4)]}]},
        'vir_slot': [{'id': '254', 'tray_type': 'PETG', 'tray_color': '000000FF',
                      'remain': '100', 'tray_info_idx': 'GFG99', 'tag_uid': 'private'}],
        'vt_tray': {'tray_type': 'private'}, 'device': {'sn': 'private'}
    }


class InventoryTests(unittest.TestCase):
    def setUp(self):
        self.ledger = collector.Ledger(':memory:')
        self.addCleanup(self.ledger.db.close)
        self.ledger.state = 'listening'

    def test_idle_uses_existing_queue_no_persistence(self):
        self.assertNotIn('inventory', self.ledger.batch())
        self.ledger.record(report(), START)
        batch = self.ledger.batch()
        self.assertEqual(batch['schema'], 'strate.queue.v1')
        self.assertEqual(batch['jobs'], [])
        self.assertEqual(batch['pending'], 0)
        inv = batch['inventory']
        self.assertEqual(inv['at'], START)
        self.assertFalse(inv['partial'])
        self.assertEqual(len(inv['trays']), 5)
        self.assertEqual(inv['trays'][0], dict(slot='AMS 1 · 1', material='PLA', color='#FFAABB',
                                               remainingPct=0, profileId='GFA00', at=START))
        self.assertEqual(inv['trays'][4], dict(slot='Externe', material='PETG', color='#000000',
                                               remainingPct=None, profileId='GFG99', at=START))
        self.assertNotIn('private', json.dumps(batch))
        self.assertNotIn('inventory', self.ledger.status())
        database = '\n'.join(self.ledger.db.iterdump())
        for field in ('private', 'FFAABB', 'GFA00', 'inventory', 'trays'):
            self.assertNotIn(field, database)

    def test_partial_report_does_not_refresh_other_section(self):
        with patch.object(collector.time, 'monotonic', return_value=0):
            self.ledger.record(report(), START)
        delta = {'ams': {'ams': [{'id': '1', 'tray': [
            {'id': '2', 'tray_type': 'ABS', 'remain': -1, 'tray_color': '00000000'}]}]}}
        with patch.object(collector.time, 'monotonic', return_value=10):
            self.ledger.record(delta, LATER)
            inv = self.ledger.batch()['inventory']
            self.assertTrue(inv['partial'])
            self.assertEqual(inv['at'], LATER)
            new, old = inv['trays']
            self.assertEqual(new, dict(slot='AMS 2 · 3', material='ABS', color=None,
                                       remainingPct=None, profileId=None, at=LATER))
            self.assertEqual(old['at'], START)
        with patch.object(collector.time, 'monotonic', return_value=collector.INVENTORY_TTL + 1):
            self.assertEqual(self.ledger.batch()['inventory']['trays'], [new])
        with patch.object(collector.time, 'monotonic', return_value=collector.INVENTORY_TTL + 11):
            self.assertNotIn('inventory', self.ledger.batch())

    def test_disconnected_reconnected_and_empty(self):
        self.ledger.record(report(), START)
        for status in ('unpaired', 'connecting', 'waiting', 'auth_error', 'offline', 'tls_error'):
            self.ledger.state = status
            self.assertNotIn('inventory', self.ledger.batch())
        self.ledger.record({'gcode_state': 'IDLE'}, LATER, restart=True)
        self.ledger.state = 'listening'
        self.assertNotIn('inventory', self.ledger.batch())
        self.ledger.record(report(), LATER)
        self.ledger.record({'ams': {'ams': []}, 'vir_slot': []}, LATER)
        self.assertNotIn('inventory', self.ledger.batch())

    def test_legacy_and_multiple_external_rolls(self):
        self.ledger.record({'vt_tray': {'tray_type': 'PLA', 'tray_color': '334455', 'remain': 20}}, START)
        single = self.ledger.batch()['inventory']
        self.assertTrue(single['partial'])
        self.assertEqual(single['trays'][0]['slot'], 'Externe')
        self.assertIsNone(single['trays'][0]['remainingPct'])
        self.ledger.record({'vir_slot': [{'tray_type': 'PLA'}, {'tray_type': 'PETG'}]}, LATER)
        rows = self.ledger.batch()['inventory']['trays']
        self.assertEqual([x['slot'] for x in rows], ['Externe 1', 'Externe 2'])
        self.assertEqual([x['material'] for x in rows], ['PLA', 'PETG'])

    def test_malformed_report_does_not_block_job(self):
        bad = {'gcode_state': 'RUNNING', 'subtask_name': 'test', 'ams': {'ams': [
            None, {'id': -1, 'tray': {'id': 0, 'tray_type': 'private'}},
            {'id': '0', 'tray': [
                {'id': '0', 'tray_type': {'foo': 'private'}},
                {'id': '1', 'tray_type': 'PLA', 'tray_color': {'id': 'private'},
                 'remain': True, 'tray_info_idx': 'private'},
                {'id': '2', 'tray_type': 'PLA\nprivate', 'tray_info_idx': 'private'},
                {'id': 3.2, 'tray_type': 'private'}]}]},
            'vir_slot': [1, False]}
        self.ledger.record(bad, START)
        data = self.ledger.batch()
        self.assertEqual(data['jobs'][0]['name'], 'test')
        self.assertNotIn('private', json.dumps(data))
        self.assertTrue(data['inventory']['partial'])
        self.assertEqual(data['inventory']['trays'], [dict(slot='AMS 1 · 2', material='PLA',
                         color=None, profileId=None, remainingPct=None, at=START)])

    def test_unrelated_push_never_refreshes_inventory(self):
        self.ledger.record(report(), START)
        before = self.ledger.batch()['inventory']
        self.ledger.record({'ams': {'ams': [{'id': '0', 'humidity': '3'}]}}, LATER)
        self.assertEqual(self.ledger.batch()['inventory'], before)
        self.ledger.record({'gcode_state': 'IDLE'}, LATER)
        self.assertEqual(self.ledger.batch()['inventory'], before)


if __name__ == '__main__':
    unittest.main()
