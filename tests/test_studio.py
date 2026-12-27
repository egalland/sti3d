"""Le relais transmet un fichier contrôlé à Studio sans communiquer avec une imprimante."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'pc'))
import studio


class TestStudio(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cache = self.root/'cache'
        self.report = str(uuid.uuid4())
        self.job = {'kind':'studio','payload':{'report':self.report,'session':studio.SESSION}}
        self.src = self.root/'controle.3mf'
        exe = self.root/'programme-fictif'
        exe.touch()
        mocked = patch.object(studio,'EXE',exe)
        mocked.start()
        self.addCleanup(mocked.stop)
        self.pack()

    @staticmethod
    def seal(data, decode=False):
        return data

    def pack(self, extra=False):
        with zipfile.ZipFile(self.src,'w') as archive:
            archive.writestr('3D/3dmodel.model','<model><resources><object/></resources><build><item/></build></model>')
            archive.writestr('3D/Objects/part.model','exemple')
            archive.writestr('Metadata/project_settings.config',json.dumps({'printer_settings_id':studio.MACHINE}))
            archive.writestr('Metadata/slice_info.config','<config><plate><metadata key="index" value="2"/></plate></config>')
            archive.writestr('Metadata/model_settings.config','<config><object/><plate><metadata key="plater_id" value="2"/>'
                '<metadata key="gcode_file" value="Metadata/plate_2.gcode"/><model_instance/></plate></config>')
            archive.writestr('Metadata/_rels/model_settings.config.rels','<Relationships><Relationship Target="/Metadata/plate_2.gcode"/></Relationships>')
            archive.writestr('Metadata/plate_2.gcode',b'contenu fictif')
            archive.writestr('Metadata/plate_2.gcode.md5','exemple')
            if extra:
                archive.writestr('Metadata/plate_1.gcode',b'autre plateau')

    def test_sliced_only(self):
        file = studio.retain(self.src,2,self.report,self.cache,self.seal)
        self.assertIn(self.report,studio.available(self.cache,self.seal)['reports'])
        with zipfile.ZipFile(file) as package:
            self.assertNotIn('3D/Objects/part.model', package.namelist())
            self.assertNotIn(b'<object',package.read('3D/3dmodel.model'))
            self.assertNotIn(b'model_instance',package.read('Metadata/model_settings.config'))
            self.assertEqual(package.read('Metadata/plate_2.gcode'),b'contenu fictif')
        with patch.object(studio.subprocess,'Popen') as launch:
            self.job['payload']['command']='autre'
            self.job['payload']['path']='../autre.3mf'
            ok,_,usage = studio.open_plate(self.job,self.cache,self.seal)
            self.assertTrue(ok)
            self.assertIsNone(usage)
            launch.assert_called_once()
            self.assertEqual(launch.call_args.args[0],[str(studio.EXE),str(file)])
            self.assertFalse(launch.call_args.kwargs['shell'])

    def test_refuse_wrong_slice_or_multiple(self):
        with self.assertRaises(studio.Review):
            studio.retain(self.src,1,self.report,self.cache,self.seal)
        self.pack(extra=True)
        with self.assertRaises(studio.Review):
            studio.retain(self.src,2,self.report,self.cache,self.seal)
        self.assertEqual(studio.available(self.cache,self.seal)['reports'],[])

    def test_no_launch_on_replaced_file_or_stale_session(self):
        file = studio.retain(self.src,2,self.report,self.cache,self.seal)
        with patch.object(studio.subprocess,'Popen') as launch:
            for args in [{'session':'autre'}, {'report':'../ailleurs'}, {'report':str(uuid.uuid4())}]:
                self.assertFalse(studio.open_plate(dict(self.job,payload={**self.job['payload'],**args}),self.cache,self.seal)[0])
            file.write_bytes(b'0'*file.stat().st_size)
            self.assertFalse(studio.open_plate(self.job,self.cache,self.seal)[0])
            launch.assert_not_called()

    @unittest.skipUnless(sys.platform == 'win32','Relais Windows')
    def test_handoff_does_not_invoke_ai(self):
        import relais
        with patch.object(relais,'codex') as ai, patch.object(studio,'open_plate',return_value=(True,'ouverture',None)) as handoff:
            self.assertTrue(relais.process_job(self.job,None)[0])
            handoff.assert_called_once()
            ai.assert_not_called()
