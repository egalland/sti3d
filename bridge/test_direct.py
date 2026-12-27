import json
import unittest
from pathlib import Path
import tempfile
import collector

class DirectTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.ledger=collector.Ledger(Path(tmp.name)/'follow.sqlite3')
        self.addCleanup(self.ledger.db.close)
        self.ledger.state='listening'
    def feed(self,n,reset=False,**d):
        self.ledger.record(d,f'2026-12-20T14:00:{n:02d}+00:00',reset)
        return self.ledger.direct()
    def test_partial(self):
        a=self.feed(1,True,gcode_state='RUNNING',mc_percent=17,mc_remaining_time='53',layer_num=22,total_layer_num=112,
                    subtask_name='C:/private/Model?code=test',bed_temper='54.9',nozzle_temper=211.33,
                    device_id='secret',ams={'ams':[{'id':'0','tray':[dict(id='1',tray_type='PLA',tray_color='009955FF',tag_uid='secret')]}]})
        self.assertEqual(a['percent'],17)
        self.assertEqual(a['remainingMin'],53)
        self.assertEqual(a['trays'][0]['material'],'PLA')
        self.assertNotIn('secret',json.dumps(a))
        self.assertNotIn('private',json.dumps(a))
        b=self.feed(2,bed_temper=55)
        self.assertEqual((b['bed'],b['nozzle'],b['phase'],b['layer']),(55,211.3,'RUNNING',22))
        self.assertEqual(b['percent'],17)
        c=self.feed(3,gcode_state='IDLE',mc_percent=99)
        self.assertNotIn('percent',c)
        self.assertFalse(c['name'])
        self.ledger.state='auth_error'
        self.assertEqual(self.ledger.direct(),{})
    def test_reconnect(self):
        self.feed(0,True,gcode_state='RUNNING',mc_percent=80,nozzle_temper=200)
        a=self.feed(2,True,bed_temper='nan')
        self.assertIsNone(a.get('nozzle'))
        self.assertIsNone(a.get('percent'))
        self.assertIsNone(a.get('bed'))
        self.assertEqual(a.get('phase'),'UNKNOWN')
        self.assertNotIn('NaN',json.dumps(a))
    def test_new_task(self):
        self.feed(0,True,gcode_state='RUNNING',subtask_id='old',mc_percent=80)
        b=self.feed(2,gcode_state='RUNNING',subtask_id='new')
        self.assertIsNone(b.get('percent'))
        self.assertIsNone(self.feed(3,mc_percent=110).get('percent'))
