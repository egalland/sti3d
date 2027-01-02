"""Profils fictifs en répertoire temporaire, sans imprimante ni Bambu Studio."""

import json
from pathlib import Path
import tempfile
import unittest

from filament_presets import resolve_preset


MODEL = 'Bambu Lab X2D 0.4 nozzle'


class PresetTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.system = self.root / 'system/BBL/filament'

    @staticmethod
    def write(folder, name, **values):
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / (name + '.json')
        path.write_text(json.dumps(dict(name=name, **values)), encoding='utf-8-sig')
        return path

    def custom(self, account='demo', **changes):
        data = dict(filament_id='P1234567', filament_vendor=['Atelier'],
                    filament_type=['PLA'], compatible_printers=[MODEL],
                    nozzle_temperature_range_low=['195'], nozzle_temperature_range_high=['225'])
        path = self.write(self.root / 'user' / account / 'filament/base',
                          'Atelier PLA Matte @' + MODEL, **{**data, **changes})
        path.with_suffix('.info').write_text('setting_id = TEST_42\n', encoding='utf-8')
        return path

    def read(self, brand='Atelier', material='PLA Matte', color='#ab12cD'):
        return resolve_preset(brand, material, color, self.root)

    def test_user_sidecar_and_normalization(self):
        self.custom()
        self.assertEqual(self.read('  ATELIER ', 'pla  MATTE'), {
            'tray_info_idx': 'P1234567', 'setting_id': 'TEST_42', 'tray_color': 'AB12CDFF',
            'nozzle_temp_min': 195, 'nozzle_temp_max': 225, 'tray_type': 'PLA'})

    def test_inheritance_and_system_override(self):
        self.write(self.system, 'common', filament_type=['PETG'], filament_vendor=['Generic'],
                   nozzle_temperature_range_low=['210'], nozzle_temperature_range_high=['250'])
        self.write(self.system, 'Bambu PETG HF @base', inherits='common', filament_vendor=['Bambu Lab'],
                   filament_id='GFG02', nozzle_temperature_range_low=['220'])
        self.write(self.system, 'Bambu PETG HF @BBL X2D 0.4 nozzle', inherits='Bambu PETG HF @base',
                   compatible_printers=[MODEL], setting_id='TEST_2', nozzle_temperature_range_high=['260'])
        self.assertEqual(self.read('Bambu Lab', 'PETG HF'), {
            'tray_info_idx': 'GFG02', 'setting_id': 'TEST_2', 'tray_color': 'AB12CDFF',
            'nozzle_temp_min': 220, 'nozzle_temp_max': 260, 'tray_type': 'PETG'})

    def test_no_guessing_from_similar_names(self):
        self.custom()
        for brand, grade in [('Atelier', 'PLA Basic'), ('Atelier', 'PLA'), ('Autre', 'PLA Matte'),
                             ('', 'PETG'), (None, 'PLA'), ('Atelier', 'ABS')]:
            with self.subTest(brand=brand, grade=grade), self.assertRaises(ValueError):
                self.read(brand, grade)

    def test_wrong_profile_or_bad_ranges(self):
        for changes in [dict(compatible_printers=['Bambu Lab X2D 0.6 nozzle']),
                        dict(filament_type=['PETG']), dict(filament_vendor=['Autre']),
                        dict(filament_id='../profil'), dict(nozzle_temperature_range_low=[]),
                        dict(nozzle_temperature_range_low=['195', '210']),
                        dict(nozzle_temperature_range_low=['230']),
                        dict(nozzle_temperature_range_high=['900']), dict(nozzle_temperature_range_low=True)]:
            self.custom(**changes)
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.read()

    def test_unknown_or_conflicting_id(self):
        self.custom().with_suffix('.info').write_text('', encoding='utf-8')
        with self.assertRaises(ValueError):
            self.read()
        self.custom(setting_id='TEST_OTHER')
        with self.assertRaises(ValueError):
            self.read()

    def test_ambiguous_between_accounts(self):
        self.custom()
        self.custom('autre', filament_id='P7654321')
        with self.assertRaises(ValueError):
            self.read()

    def test_invalid_color(self):
        self.custom()
        for color in ('#12345g', '#1234', '#123456FF', '#123456\n', None):
            with self.subTest(color=color), self.assertRaises(ValueError):
                self.read(color=color)

    def test_corrupt_json_and_inheritance(self):
        self.custom().write_text('{', encoding='utf-8')
        with self.assertRaises(ValueError):
            self.read()
        for parent in ('../ailleurs', 'Atelier PLA Matte @' + MODEL):
            self.custom(inherits=parent)
            with self.subTest(parent=parent), self.assertRaises(ValueError):
                self.read()


if __name__ == '__main__':
    unittest.main()
