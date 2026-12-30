"""Vérifications de bout en bout avec journal et machine simulés."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import os
import sys
import types
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parent))
import gallery_sync as g


class Client:
    def __init__(self):
        self.plan='need'
        self.fail=False
        self.sent=[]

    def send(self,value,archive=None):
        if archive is None:
            return dict(plan=[self.plan]*len(value['items']))
        if self.fail:
            raise OSError('indisponible')
        self.sent.append((value,archive))
        return dict(state='saved')


class Sync(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home=Path(tmp.name)
        self.relay=types.SimpleNamespace(BASE=home/'pc',STOP=home/'pause',atomic=lambda p,b:p.write_bytes(b))
        self.relay.BASE.mkdir()
        self.job=dict(id='c'*32,name='Pièce',state='FINISH',plate='2',
                      firstSeen='2025-01-02T10:00:00+00:00',lastSeen='2025-01-02T11:00:00+00:00')
        self.stamp=g._stamp(self.job['firstSeen'])
        self.now=self.stamp+3601
        path=home/'exemple.3mf'
        with zipfile.ZipFile(path,'w') as archive:
            archive.writestr('Metadata/plate_2.gcode','')
        os.utime(path,(self.stamp,self.stamp))
        self.model=dict(time=self.stamp,plate=2,path=path,name='PIÈCE.gcode.3mf')
        self.client=Client()
        self.run_sync=lambda delay=0:g.cycle(self.relay,self.client,self.now+delay)
        job_list=patch.object(g,'recent_jobs',return_value=[self.job])
        job_list.start();self.addCleanup(job_list.stop)
        local=patch.object(g.gallery_sources,'discover',return_value=[self.model])
        self.local=local.start();self.addCleanup(local.stop)
        offline=patch.object(g.x2d_media,'connect',side_effect=OSError('machine éteinte'))
        offline.start();self.addCleanup(offline.stop)
        converter=patch.object(g,'optimize',return_value=b'capture')
        self.converter=converter.start();self.addCleanup(converter.stop)

    def test_numeric_plate_and_exact_job(self):
        result=g.identify(self.model,[self.job],True)
        self.assertEqual((result['plate'],result['job']),('2',self.job['id']))
        self.assertIsNone(g.identify(self.model,[self.job,self.job],True))
        self.assertIsNone(g.identify(self.model,[],True))
        self.assertIsNone(g.identify(self.model,[dict(self.job,name='Autre')]))
        self.assertIsNone(g.identify(self.model,[dict(self.job,plate='1')]))
        self.assertIsNone(g.identify(self.model,[dict(self.job,state='CANCELLED')]))
        self.assertIsNone(g.identify(dict(self.model,time=self.stamp+76),[self.job],True))
        self.assertEqual(g.plate_number(self.model['path'],''),2)
        with self.assertRaises(ValueError):
            g.plate_number(self.model['path'],'1')

    def test_capture_before_completion_then_no_video(self):
        self.job['state']='RUNNING'
        self.assertEqual(self.run_sync()['pending'],1)
        self.assertFalse(self.converter.called)
        self.model['path'].unlink()
        self.local.return_value=[]
        self.job['state']='FINISH'
        self.assertEqual(self.run_sync()['saved'],1)
        self.assertEqual(self.client.sent[0][1],b'capture')
        self.assertFalse(list((self.relay.BASE/'Galerie').glob('*.3mf')))
        self.assertFalse(list((self.relay.BASE/'Galerie').glob('*.zip')))

    def test_restart_after_failed_upload_does_not_convert_twice(self):
        self.client.fail=True
        self.assertEqual(self.run_sync()['errors'],1)
        self.client.fail=False
        self.assertEqual(self.run_sync(5)['pending'],1)
        self.assertEqual(self.run_sync(61)['saved'],1)
        self.assertEqual(self.run_sync(66)['pending'],0)
        self.assertEqual(len(self.client.sent),1)
        self.assertEqual(self.converter.call_count,1)

    def test_cancelled_after_cache_and_manual_keep(self):
        self.job['state']='PAUSE'
        self.assertEqual(self.run_sync()['pending'],1)
        self.job['state']='FAILED'
        self.assertEqual(self.run_sync()['pending'],0)
        self.assertFalse(self.client.sent)
        self.assertFalse(self.converter.called)

    def test_manual_model_and_late_journal(self):
        self.client.plan='wait'
        self.assertEqual(self.run_sync()['pending'],1)
        self.client.plan='manual'
        self.assertEqual(self.run_sync()['pending'],0)
        self.assertFalse(self.converter.called)
        self.assertFalse(self.client.sent)

    def test_second_job_with_same_name_and_plate_is_a_new_print(self):
        self.assertEqual(self.run_sync()['saved'],1)
        self.job.update(id='b'*32,firstSeen='2025-01-02T11:00:02+00:00',lastSeen='2025-01-02T12:00:00+00:00')
        stamp=self.stamp+3602
        os.utime(self.model['path'],(stamp,stamp))
        self.model.update(time=stamp)
        self.assertEqual(self.run_sync(3601)['saved'],2)
        self.assertEqual(len(self.client.sent),2)

    def test_disabled_stops_the_queue(self):
        self.relay.STOP.touch()
        self.assertEqual(self.run_sync()['pending'],0)
        self.assertFalse(self.converter.called)


if __name__=='__main__':
    unittest.main()
