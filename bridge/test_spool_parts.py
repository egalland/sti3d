"""Relevés fictifs et tranchage temporaire. Pas d'imprimante ni de réseau."""
import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile
from datetime import datetime

import collector


START = '2026-03-16T08:30:00+00:00'
AMS = {'id': '0', 'tray_type': 'PLA', 'tray_color': 'C3392AFF',
       'tray_info_idx': 'GFA00', 'tag_uid': 'private'}
EXT = {'id': '254', 'tray_type': 'PETG', 'tray_color': 'ABC100FF',
       'tray_info_idx': 'GFG99', 'tray_uuid': 'private'}
DUAL = """; filament weight [g] : 1.25, 0.00, 3.75
; total filament weight [g] : 5
; filament_type = PLA;ABS;PETG
; filament_ids = GFA00;GFB00;GFG99
; filament_colour = #C3392A;#000000;#ABC100
; filament_map = 1,1,2
; filament_nozzle_map = 0,0,1
; nozzle_diameter = 0.4,0.4
"""
MONO = """; filament weight [g] : 5
; filament_type = PLA
; filament_colour = #c3392a
; nozzle_diameter = 0.4
"""


class SpoolPartsTests(unittest.TestCase):
    def run_job(self, source=DUAL, mapping=(0, -1, 254), second=None,
                first=None, end='FINISH', partial=False):
        ledger = collector.Ledger(':memory:')
        self.addCleanup(ledger.db.close)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'Cube.gcode.3mf'
            with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
                z.writestr('Metadata/plate_1.gcode', source + 'G1 X0 Y0\n')
            mtime = datetime.fromisoformat(START).timestamp() - 10
            os.utime(path, (mtime, mtime))
            if not partial:
                ledger.record({'gcode_state': 'IDLE'}, '2026-03-16T08:29:55+00:00', folder=folder)
            delta = {'gcode_state': 'RUNNING', 'subtask_name': 'Cube', 'gcode_file': 'plate_1.gcode',
                     'ams': {'ams': [{'id': '0', 'tray': [AMS]}], 'tray_now': 0},
                     'vir_slot': [EXT], **(first or {})}
            if mapping is not None:
                delta['ams_mapping'] = list(mapping)
            ledger.record(delta, START, folder=folder)
            self.assertNotIn('spoolParts', ledger.batch()['jobs'][0])
            ledger.record(second if second is not None else {'ams': {'tray_now': 0}},
                          '2026-03-16T08:30:25+00:00', folder=folder)
            ledger.record({'gcode_state': end}, '2026-03-16T08:30:45+00:00', folder=folder)
            self.assertIsNone(ledger.usage)
            job, = ledger.batch()['jobs']
            self.assertNotIn('private', json.dumps(job))
            return job

    def test_explicit_dual_ams_external(self):
        job = self.run_job(second={'ams': {'tray_now': 254}})
        self.assertEqual(job['estimatedG'], 5.0)
        self.assertEqual(job['spoolParts'], [
            dict(slot='A1', g=1.25, material='PLA', color='#C3392A'),
            dict(slot='Ext', g=3.75, material='PETG', color='#ABC100')])

    def test_two_ams_slots_and_unambiguous_grouping(self):
        first = {'ams': {'ams': [{'id': '0', 'tray': [AMS, {**EXT, 'id': 3}]}], 'tray_now': 3}}
        parts = self.run_job(mapping=(0, -1, 3), first=first)['spoolParts']
        self.assertEqual([x['slot'] for x in parts], ['A1', 'A4'])
        merged = DUAL.replace('PETG', 'PLA').replace('ABC100', 'C3392A').replace('GFG99', 'GFA00')
        self.assertEqual(self.run_job(merged, (0, -1, 0))['spoolParts'],
                         [dict(slot='A1', g=5.0, material='PLA', color='#C3392A')])

    def test_mono_repeated_signal(self):
        self.assertEqual(self.run_job(MONO, None)['spoolParts'],
                         [dict(slot='A1', g=5.0, material='PLA', color='#C3392A')])
        ext = MONO.replace('PLA', 'PETG').replace('c3392a', 'ABC100')
        job = self.run_job(ext, None, first={'ams': {'tray_now': 254}}, second={'ams': {'tray_now': 254}})
        self.assertEqual(job['spoolParts'][0]['slot'], 'Ext')

    def test_reject_ambiguous_routes_keep_total(self):
        for data in [
                dict(mapping=None), dict(mapping=(0, 254)), dict(mapping=(254, 0, 0)),
                dict(mapping=(0, -1, 255)), dict(mapping=(0, -1, 4)),
                dict(first={'vir_slot': [EXT, EXT]}), dict(first={'ams_mapping2': [0, 1]}),
                dict(second={'ams_mapping': [0, -1, 1]}), dict(second={'ams': {'tray_now': 2}}),
                dict(second={'ams': {'ams': [{'id': 0, 'tray': [{**AMS, 'tray_color': 'FFFFFF'}]}]}}),
                dict(source=DUAL.replace('GFA00', 'GFA01')),
                dict(source=DUAL.replace('C3392A', 'C3392B')),
                dict(source=DUAL.replace('PETG', 'ABS')),
                dict(source=DUAL.replace('filament_colour', 'other')),
                dict(source=DUAL.replace('3.75', '3.74')),
                dict(source=MONO, mapping=None, second={}),
                dict(source=MONO, mapping=None, second={'ams': {'tray_now': 254}}),
                dict(source=MONO.replace('0.4', '0.4,0.4'), mapping=None)]:
            with self.subTest(data=data):
                job = self.run_job(**data)
                self.assertEqual(job['estimatedG'], 5.0)
                self.assertNotIn('spoolParts', job)

    def test_no_incomplete_or_failed(self):
        for data in [dict(end='FAILED'), dict(end='CANCELED'), dict(partial=True)]:
            job = self.run_job(**data)
            self.assertNotIn('estimatedG', job)
            self.assertNotIn('spoolParts', job)
