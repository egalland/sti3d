"""Contrôles hors ligne avec un plateau et un lecteur de fichiers fictifs."""
import hashlib
import io
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gallery_paths as gp
import x2d_media as media


def archive(source='G1 X1', plate=1):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr(f'Metadata/plate_{plate}.gcode', source)
    return stream.getvalue()


def rectangle(number, x, tool=0):
    return f"""
; OBJECT_ID: {number}
T{tool}
G0 X{x} Y3
; FEATURE: Outer wall
; LINE_WIDTH: 0,42
G1 X{x+10} E.4
G1 Y8 E.2
G1 X{x} E.4
G1 Y3 E.2
; WIPE_START
G1 X180 Y190 E.1
; WIPE_END
; stop printing object
"""


def drawing():
    program = '; filament_colour = #FF00cc;#123456\nM83\nG90\n'
    for k in range(1, 5):
        program += f'; CHANGE_LAYER\n; Z_HEIGHT: {k*.2}\n'
        program += rectangle(1, 5) + rectangle(2, 25, 1)
        for tag in ('Support', 'Support interface', 'Prime tower', 'Skirt', 'Brim', 'Custom'):
            program += f'; FEATURE: {tag}\nG0 X100 Y100\nG1 X120 E.6\n'
        program += '; FEATURE: Outer wall\nG0 X130 Y125\nG1 X150 E-.3\nG1 X170\n'
    return program


class PathsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / 'demo.gcode.3mf'

    def test_objects_and_dimensions(self):
        self.file.write_bytes(archive(drawing(), 2))
        objects = gp.load_objects(self.file, 2)
        self.assertEqual([(k, i) for k, i, _ in objects], [('1', 0), ('2', 0)])
        for k, _, parts in objects:
            self.assertEqual(len(parts), 1)
            v, f, color = parts[0]
            self.assertEqual(color, '#FF00CC' if k == '1' else '#123456')
            self.assertEqual(v.shape[1], 3)
            self.assertEqual(f.shape[1], 3)
            self.assertGreaterEqual(f.min(), 0)
            self.assertLess(f.max(), len(v))
            for actual, expected in zip(v.max(axis=0)-v.min(axis=0), [10.42, 5.42, .8]):
                self.assertAlmostEqual(actual, expected, delta=.25)

    def test_preserve_color_changes(self):
        self.file.write_bytes(archive('M83\n; filament_colour = #000000;#FFEEDD\n; Z_HEIGHT: .2\n'
                                      + rectangle(2, 20) + rectangle(2, 50, 1)))
        groups = gp.load_objects(self.file)
        self.assertEqual(len(groups), 1)
        self.assertEqual([p[2] for p in groups[0][2]], ['#000000', '#FFEEDD'])

    def test_arcs_relative_moves_and_absolute_extrusion(self):
        path = self.file.with_suffix('.gcode')
        path.write_text('; Z_HEIGHT: .2\nG0 X20 Y15\nG91\nM82\nG92 E5\n'
                        '; FEATURE: Outer wall\nG3 X10 I5 J0 E6\nG2 X-10 I-5 J0 E7\n'
                        'G1 X75 E5\n', encoding='utf-8')
        v, _, c = gp.load_objects(path)[0][2][0]
        self.assertIsNone(c)
        self.assertAlmostEqual(v[:, 0].max(), 30.2, delta=.25)
        self.assertAlmostEqual(v[:, 1].min(), 9.8, delta=.25)
        self.assertLess(v[:, 1].max(), 15.4)

    def test_refuse_wrong_plate_or_no_object(self):
        self.file.write_bytes(archive(drawing(), 2))
        for plate in (0, 1, 3):
            with self.assertRaises(ValueError):
                gp.load_objects(self.file, plate)
        self.file.write_bytes(archive('; Z_HEIGHT: .2\n; FEATURE: Support\nG0 X0 Y0\nG1 X10 E1'))
        with self.assertRaises(ValueError):
            gp.load_objects(self.file)

    def test_guardrails(self):
        self.file.write_bytes(archive(drawing()))
        for name in ('MAX_GCODE', 'MAX_POINTS', 'MAX_STROKES', 'MAX_VOXELS',
                     'MAX_TOTAL_VOXELS', 'MAX_FACES'):
            with self.subTest(name=name), patch.object(gp, name, 1), self.assertRaises(ValueError):
                gp.load_objects(self.file)
        with patch.object(gp, 'MAX_SECONDS', -1), self.assertRaises(TimeoutError):
            gp.load_objects(self.file)


class FakePrinter(media._Channel):
    def __init__(self):
        super().__init__(None)
        self.data = archive()
        self.item = dict(name='demo.gcode.3mf', path='/userdata/model/history/demo.gcode.3mf',
                         size=len(self.data), time=1200)
        self.allowed = True
        self.listed = self.item
        self.calls = []
        self.checksum = None
        self.offset = 0

    def _exchange(self, command, **request):
        self.calls.append(command)
        if command == 7:
            yield dict(allow_internal_model_download=self.allowed), b'', True
        elif command == 1:
            yield dict(file_lists=[self.listed]), b'', True
        elif command == 4:
            if request != dict(path=self.item['path'], offset=0):
                raise AssertionError('Mauvais fichier')
            n = len(self.data)
            md5 = self.checksum or hashlib.md5(self.data, usedforsecurity=False).hexdigest()
            yield dict(size=n, total=n, offset=self.offset, file_md5=md5), self.data, True
        else:
            raise AssertionError('Commande inattendue')


class ProjectTest(unittest.TestCase):
    def test_read_only(self):
        printer = FakePrinter()
        self.assertEqual(printer.project(printer.item), printer.data)
        self.assertEqual(printer.calls, [7, 1, 4, 1])
        self.assertIsNone(printer._deadline)

    def test_no_logical_permission(self):
        printer = FakePrinter()
        printer.allowed = False
        with self.assertRaises(PermissionError):
            printer.project(printer.item)
        self.assertEqual(printer.calls, [7])

    def test_model_replaced(self):
        printer = FakePrinter()
        printer.listed = dict(printer.item, time=2400)
        with self.assertRaises(ValueError):
            printer.project(printer.item)
        self.assertEqual(printer.calls, [7, 1])

    def test_no_external_path_or_excessive_size(self):
        printer = FakePrinter()
        for change in (dict(size=media.MAX_PROJECT+1), dict(path='/other/demo.gcode.3mf'),
                       dict(name='../demo.gcode.3mf', path='/userdata/model/history/../demo.gcode.3mf')):
            with self.assertRaises(ValueError):
                printer.project(dict(printer.item, **change))
        with self.assertRaises(InterruptedError):
            printer.project(printer.item, active=lambda: False)
        self.assertEqual(printer.calls, [])

    def test_integrity(self):
        for change in ('checksum', 'offset', 'data'):
            printer = FakePrinter()
            if change == 'data':
                printer.data = b'PK\x03\x04' + bytes(len(printer.data)-4)
            else:
                setattr(printer, change, 1)
            with self.assertRaises(ValueError):
                printer.project(printer.item)
            self.assertIsNone(printer._deadline)

    def test_timeout(self):
        channel = media._Channel(None)
        channel._deadline = -1
        with self.assertRaises(TimeoutError):
            channel._read(16)


if __name__ == '__main__':
    unittest.main()
