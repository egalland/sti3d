"""Scénarios hors ligne. Aucune connexion et aucun programme externe."""
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'pc'))
import preparation as prep


def project(extra=None, files=()):
    memory = io.BytesIO()
    cfg = {'filament_type': ['PLA'], **(extra or {})}
    plate = '<plate><metadata key="plater_id" value="{}"/><model_instance/></plate>'
    with zipfile.ZipFile(memory, 'w') as archive:
        archive.writestr('Metadata/project_settings.config', json.dumps(cfg))
        archive.writestr('Metadata/model_settings.config', '<config>'+plate.format(1)+plate.format(2)+'</config>')
        archive.writestr('3D/3dmodel.model', '<model><metadata name="Title">Jeton exemple</metadata><resources/></model>')
        for name in files:
            archive.writestr(name, '')
    return memory.getvalue()


class Preparation(unittest.TestCase):
    def setUp(self):
        self.plan = dict(name='Jeton exemple', part='P2 · Face', stage='todo')
        self.job = dict(kind='prepare', id='exemple', payload={'plan': self.plan})

    def test_exact_or_unique_model(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            model = root / 'Jeton bleu.3mf'
            model.write_bytes(project())
            self.assertEqual(prep.local_source(self.plan, [root]), model)
            other = root / 'Jeton vert.3mf'
            other.write_bytes(model.read_bytes())
            self.assertEqual(prep.local_source(self.plan, [root]).read_bytes(), model.read_bytes())
            other.write_bytes(model.read_bytes().replace(b'PLA', b'ABS'))
            with self.assertRaisesRegex(prep.Review, 'Plusieurs'):
                prep.local_source(self.plan, [root])
            for bad in ['../Jeton bleu.3mf', 'Jeton.gcode.3mf', 'absent.3mf']:
                with self.assertRaises(prep.Review):
                    prep.local_source(dict(self.plan, file=bad), [root])
            self.assertEqual(prep.local_source(dict(self.plan, file=model.name), [root]), model)

    def test_plate(self):
        with zipfile.ZipFile(io.BytesIO(project())) as z:
            self.assertEqual(prep.safe_project(z, self.plan)[2], 2)
            for part in ['P3', 'Face', 'P0', 'Plateau 100']:
                with self.assertRaises(prep.Review):
                    prep.safe_project(z, dict(self.plan, part=part))

    def test_preserve_special_projects(self):
        for raw in [project({'filament_type': ['PLA','PETG']}), project({'post_process':['demo']}),
                    project(files=['Metadata/custom_gcode_per_layer.xml']),
                    project(files=['Metadata/plate_2.gcode']), project(files=['../voir.txt'])]:
            with zipfile.ZipFile(io.BytesIO(raw)) as z, self.assertRaises(prep.Review):
                prep.safe_project(z, self.plan)
        with self.assertRaises(prep.Review):
            prep.plain_xml(b'<!DOCTYPE test><test/>')

    def test_spool_and_material(self):
        cfg = {'filament_type':['PLA'], 'filament_settings_id':['Generic PLA Wood']}
        stock = [dict(slot='Ext', material='PLA', shade='Bleu'),
                 dict(slot='B1', material='PLA mat', shade='Chêne', remaining=100)]
        result = prep.proposal(self.plan, cfg, stock)
        self.assertEqual(result[3], stock[1])
        self.assertIn('simulation', result[4].lower())
        self.assertTrue(prep.proposal(dict(self.plan, slot='Ext'), cfg, stock)[2])
        self.assertFalse(prep.proposal(dict(self.plan, slot='B1', grams=150), cfg, stock)[3])
        self.assertFalse(prep.proposal(dict(self.plan, spool='inconnu'), cfg, stock)[3])
        for kind in ['PETG', 'ABS', 'PLA-CF']:
            with self.assertRaises(prep.Review):
                prep.proposal(dict(self.plan, filament=kind), cfg, stock)

    def test_input_hash_and_stage(self):
        self.job['payload']['source'] = {'hash':'b'*64}
        with patch.object(prep, 'execute') as bambu:
            ok, report = prep.prepare(self.job, lambda _: project(), None)
            self.assertFalse(ok)
            self.assertIn('ne correspond pas', report)
            self.plan['stage'] = 'printing'
            self.assertFalse(prep.prepare(self.job, None, None)[0])
            bambu.assert_not_called()

    def test_slice_warnings(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            cfg = dict(printer_settings_id=prep.MACHINE, filament_map=['1'], filament_settings_id=['PLA'])
            data = {'index': '2', 'outside':'false', 'pause_count':'0', 'weight':'10', 'prediction':'60'}
            xml = ''.join('<metadata key="{}" value="{}"/>'.format(k, v) for k,v in data.items())
            stats = dict(return_code=0, sliced_plates=[dict(id=2)])
            for elem in ['<object skipped="false"/>','<object skipped="true"/>','<warning/>']:
                with zipfile.ZipFile(folder/'controle.3mf', 'w') as z:
                    z.writestr('Metadata/project_settings.config', json.dumps(cfg))
                    z.writestr('Metadata/slice_info.config', '<config><plate>'+xml+elem+'</plate></config>')
                if 'false' in elem:
                    self.assertEqual(prep.inspect_result(folder, stats, 2, cfg, 1), (10,60,False))
                else:
                    with self.assertRaises(prep.Review):
                        prep.inspect_result(folder, stats, 2, cfg, 1)

    @unittest.skipUnless(sys.platform == 'win32', 'Relais Windows')
    def test_non_interactive_report(self):
        import relais
        self.job['lease'] = 'exemple'
        with patch.object(relais, 'heartbeat') as beat, \
                patch.object(prep, 'prepare', return_value=(True,'Simulation')) as run, \
                patch.object(relais, 'codex', return_value=(True, 'Question ?\nConseil.', {'input':1})):
            ok, report, usage = relais.process_job(self.job, 'demo')
            self.assertTrue(ok)
            self.assertEqual(usage['input'], 1)
            self.assertIn('Simulation', report)
            self.assertIn('Conseil.', report)
            self.assertNotIn('?', report)
            self.assertIn('sans aucune question', relais.prompt_for(self.job))
            self.assertIn('read-only', relais.command('demo'))
            run.assert_called_once()
            beat.assert_called_once()
            run.return_value = (False, 'Projet à vérifier')
            self.assertFalse(relais.process_job(self.job, 'demo')[0])

    @unittest.skipUnless(sys.platform == 'win32', 'Relais Windows')
    def test_private_service_scope(self):
        import relais
        import service
        with self.assertRaises(ValueError):
            service.target('https://exemple.org/dossier')
        self.assertNotEqual(service.target('https://a.example.org'), service.target('https://b.example.org'))
        with patch.object(relais, 'KEY') as key, patch.object(relais, 'protect', return_value=b'demo'), \
                patch.object(service, 'token', return_value='exemple') as fetch:
            key.read_bytes.return_value = b'demo'
            query = relais.api_request({'op':'status'})
            fetch.assert_called_once_with(relais.SITE)
            self.assertIn('Oai-sites-authorization', query.unredirected_hdrs)
            self.assertNotIn('Oai-sites-authorization', query.headers)
            self.assertIsNone(relais.NoRedirect().redirect_request(query))
