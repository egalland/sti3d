"""Synthetic, disposable fixtures. No printer, network, or slicer required."""
import os
import tempfile
import unittest
import zipfile
from datetime import datetime
from pathlib import Path

from slicer import match_slice


HEADER = b""" ; HEADER_BLOCK_START
; model printing time: 24m 3s; total estimated time: 30m 0s
; filament weight [g] : 1.23, 0.00, 2.45
; total filament weight [g] : 3.68
; HEADER_BLOCK_END
; filament_type = PLA;ABS;PETG
G1 X10 Y10
; total filament weight [g] : 80
"""
EXPECTED = {'estimatedG': 3.68, 'material': 'PLA + PETG', 'estimatedS': 1800}


class SliceTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name).absolute()
        self.job = dict(id='a' * 32, name='Cube test', state='FINISH', partial=False,
                        firstSeen='2026-03-16T08:30:00+00:00', lastSeen='2026-03-16T09:00:00Z',
                        plate='2', observedS=1800)
        self.start = datetime.fromisoformat(self.job['firstSeen']).timestamp()

    def put(self, data=HEADER, name='Cube_TEST.gcode', delay=120):
        path = self.folder / name
        if isinstance(data, dict):
            with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
                for member, body in data.items():
                    z.writestr(member, body)
        else:
            path.write_bytes(data)
        os.utime(path, (self.start - delay, self.start - delay))
        return path

    def match(self, **job):
        return match_slice(self.folder, {**self.job, **job})

    def test_explicit_header(self):
        self.put(b'; plate_index = 2\n' + HEADER)
        self.assertEqual(self.match(), EXPECTED)
        self.assertEqual(self.match(plate='2 - Variante'), EXPECTED)
        self.assertEqual(self.match(plate='1'), {})
        self.assertEqual(self.match(name='Cube test B'), {})
        self.assertEqual(self.match(plate='2', name='Cube test_plate_1'), {})

    def test_filename(self):
        self.put(name='CUBE-test_Plate_2.gcode')
        self.assertEqual(self.match(), EXPECTED)
        self.assertEqual(self.match(plate='3'), {})
        self.assertEqual(self.match(plate=None), EXPECTED)

    def test_unknown_plate(self):
        self.put()
        self.assertEqual(self.match(), {})
        self.assertEqual(self.match(plate=''), EXPECTED)

    def test_archive_multiple(self):
        self.put({'Metadata/plate_1.gcode': b'; filament weight [g] : 8\n',
                  'Metadata/plate_2.gcode': HEADER,
                  'Metadata/plate_2.png': b'ignored'}, 'cube-test.gcode.3mf')
        self.assertEqual(self.match(), EXPECTED)
        self.assertEqual(self.match(plate='1'), {'estimatedG': 8.0, 'material': ''})
        self.assertEqual(self.match(plate=None), {})
        self.assertEqual(self.match(plate=3), {})

    def test_dubious_archive(self):
        for data in (b'not a zip', {'../Metadata/plate_2.gcode': HEADER},
                     {'Metadata/plate_2.gcode': b';plate = 3\n' + HEADER},
                     {'Metadata/plate_2.gcode': HEADER, 'metadata/PLATE_2.gcode': HEADER}):
            self.put(data, 'Cube-test.gcode.3mf')
            self.assertEqual(self.match(), {})

    def test_reject_other_jobs(self):
        self.put(name='Cube-test_plate_2.gcode')
        for state in ('FAILED', 'CANCELLED', 'RUNNING', 'IDLE', 'UNKNOWN'):
            self.assertEqual(self.match(state=state), {})
        for fields in (dict(id=''), dict(name=''), dict(partial=True), dict(observedS=0),
                       dict(observedS=21), dict(firstSeen='2026-03-16T08:30:00'),
                       dict(lastSeen='2026-03-16T08:30:30Z', observedS=30)):
            self.assertEqual(self.match(**fields), {})

    def test_no_guessing(self):
        for data in (b';filament used [mm] = 15\n', b';filament weight [g] = -3\n',
                     b';filament weight [g] = 0\n', b';filament weight [g] = 11\n' + HEADER,
                     b';filament weight [g] = 0.234, NaN\n',
                     b';total filament weight [g] = 23\n' + HEADER,
                     b'G28\n' + HEADER, b';ignored\n' * 18000 + HEADER):
            self.put(data, 'Cube-test_plate_2.gcode')
            self.assertEqual(self.match(), {})

    def test_missing_optional_data(self):
        self.put(b';filament used [g] = 2.33, 5.2\n;filament_type = PLA;PLA\n')
        self.assertEqual(self.match(plate=None), {'estimatedG': 7.53, 'material': 'PLA'})

    def test_recent_unique_only(self):
        for delay in (-1, 901, 3600):
            self.put(delay=delay)
            self.assertEqual(self.match(plate=None), {})
        self.put(delay=900)
        self.assertEqual(self.match(plate=None), EXPECTED)
        self.put(name='Cube test.gcode')
        self.assertEqual(self.match(plate=None), {})

    def test_no_traversal_or_nested_files(self):
        (self.folder / 'nested').mkdir()
        self.put(name='nested/Cube test.gcode')
        self.put(name='Cube test.3mf')
        self.put(name='plate_2.gcode')
        self.assertEqual(self.match(plate=None), {})
        self.assertEqual(self.match(name='plate_2.gcode'), {})
        self.assertEqual(match_slice(self.folder / 'nested' / '..', self.job), {})
        self.assertEqual(match_slice(None, self.job), {})


if __name__ == '__main__':
    unittest.main()
