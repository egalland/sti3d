"""Tranchages et dossiers Studio fictifs, sans accès à une imprimante."""
import json
import os
from pathlib import Path
import struct
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
from zipfile import ZipFile
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gallery_sources as sources


def _png(offset=0):
    def chunk(name, data):
        return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))
    line = bytes(4 * (80 + offset)) + b'\x11\x22\x33\xff' * 40 + bytes(4 * (392 - offset))
    return (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', 512, 512, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress((b'\0' + line) * 512))
            + chunk(b'IEND', b''))


def _project(path, *, sliced=False, identity='cube', label='Essai', number=2,
             title='Cube', offset=0, scale=1, skipped=False, instance='8'):
    path.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(path, 'w') as archive:
        archive.writestr('3D/3dmodel.model', f'''<model><metadata name="DesignModelId">{identity}</metadata>
            <resources><object id="1"><mesh/></object></resources>
            <build><item objectid="1" transform="{scale} 0 0 0 1 0 0 0 1 12 0 0"/></build></model>''')
        archive.writestr('Metadata/model_settings.config', f'''<config>
            <object id="1"><metadata key="name" value="{title}"/><metadata face_count="12"/>
            <part id="1"><metadata key="name" value="cube"/><metadata key="matrix" value="matrice"/></part></object>
            <plate><metadata key="plater_id" value="1"/></plate>
            <plate><metadata key="plater_id" value="{number}"/><metadata key="plater_name" value="{label}"/>
            <model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="0"/>
            <metadata key="identify_id" value="{instance}"/></model_instance></plate></config>''')
        archive.writestr(f'Metadata/plate_{number}.png', _png(offset))
        archive.writestr(f'Metadata/pick_{number}.png', _png(offset))
        if sliced:
            archive.writestr(f'Metadata/plate_{number}.gcode', b';synthetic example')
            archive.writestr('Metadata/slice_info.config', f'''<config>
                <plate><metadata key="index" value="{number}"/><object identify_id="8"
                name="{title}" skipped="{str(skipped).lower()}"/></plate></config>''')
    return path


class GallerySourcesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.enterContext(patch.object(Path, 'home', return_value=self.home))
        self.enterContext(patch.dict(os.environ, {'APPDATA': str(self.home), 'LOCALAPPDATA': str(self.home)}))
        self.session = self.home / 'Temp/bamboo_model/Thu_Mar_20/12_10_20#7#1'
        self.project = _project(self.home / 'Projets/Cube.3mf')
        self.sliced = _project(self.session / 'Metadata/.7.1.3mf', sliced=True)
        self.origin = self.session / 'origin.txt'
        self.origin.write_text(str(self.project), encoding='utf-8')
        self.config = self.home / 'BambuStudio/BambuStudio.conf'
        self.config.parent.mkdir()
        self.stamp = int(time.time()) + 15

    def resolve(self, name='Cube_Essai', number=2):
        return sources.resolve(self.sliced, number, self.stamp, name)

    def recent(self, *files):
        recent = {str(i): str(p) for i, p in enumerate(files)}
        self.config.write_text(json.dumps({'recent_projects': recent}) + '\n# contrôle', encoding='utf-8')

    def test_detect_only_single_sliced_archive(self):
        _project(self.sliced.with_name('.7.2_config.3mf'), sliced=True)
        _project(self.sliced.with_name('.7.3.3mf'))
        self.sliced.with_name('.7.4.3mf').write_bytes(b'broken')
        _project(self.sliced.with_name('.7.5.3mf'), sliced=True, skipped=True)
        before = self.sliced.read_bytes()
        self.assertEqual(sources.discover(), [
            dict(path=self.sliced, plate=2, time=int(self.sliced.stat().st_mtime), name='Cube_Essai')])
        self.assertEqual(self.resolve('Cube_Essai.gcode.3mf'), (self.project, 2))
        self.assertEqual(self.sliced.read_bytes(), before)
        self.assertIsNone(self.resolve('Cube_autre'))
        self.assertIsNone(self.resolve(number=1))

    def test_recent_but_not_unrelated_neighbor(self):
        self.origin.unlink()
        self.assertEqual(sources.discover(), [])
        self.assertIsNone(self.resolve())
        self.recent(self.project)
        self.assertEqual(self.resolve(), (self.project, 2))
        other = _project(self.home / 'Autre/Cube.3mf')
        self.recent(self.project, other)
        self.assertIsNone(self.resolve())
        self.recent(self.project, self.project)
        self.assertEqual(self.resolve(), (self.project, 2))

    def test_reject_different_project_plate_object_or_view(self):
        for change in (dict(identity='autre'), dict(number=3), dict(title='Autre'),
                       dict(label='Autre'), dict(offset=30)):
            with self.subTest(change=change):
                _project(self.project, **change)
                self.assertIsNone(self.resolve())
        _project(self.project)
        os.utime(self.project, (self.stamp + 70, self.stamp + 70))
        self.assertIsNone(self.resolve())

    def test_archive_copied_later_or_multiple_plates_is_not_a_new_send(self):
        os.utime(self.sliced, (self.stamp + 600, self.stamp + 600))
        self.assertEqual(sources.discover(), [])
        with ZipFile(self.sliced, 'a') as z:
            z.writestr('Metadata/plate_1.gcode', b';extra')
        self.assertIsNone(self.resolve())
        self.assertEqual(sources.discover(), [])

    def test_malformed_or_outside_profile_is_ignored(self):
        self.origin.write_text(str(self.home / '../Projets/Cube.3mf'), encoding='utf-8')
        self.config.write_text('{"recent_projects": invalid', encoding='utf-8')
        self.assertEqual(sources.discover(), [])
        self.assertIsNone(self.resolve())
        self.recent(self.home.parent / 'Cube.3mf')
        self.assertIsNone(self.resolve())

    def test_one_pixel_only_with_the_matching_scale_and_session(self):
        try:
            from PIL import Image  # noqa: F401
        except ImportError:
            self.skipTest("Pillow facultatif")
        _project(self.project, offset=1)
        backup = self.session / '.3mf'
        self.assertIsNone(self.resolve())
        _project(backup, scale=2)
        self.assertIsNone(self.resolve())
        _project(backup, instance='9')
        self.assertIsNone(self.resolve())
        _project(backup)
        self.assertEqual(self.resolve(), (self.project, 2))
        _project(self.project, offset=3)
        self.assertIsNone(self.resolve())


if __name__ == '__main__':
    unittest.main()
