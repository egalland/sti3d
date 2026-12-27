"""Scénarios purement synthétiques. Aucun socket ni accès à la production."""
import json
import tempfile
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

import collector


class LedgerTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'test.sqlite3'
        self.ledger = collector.Ledger(self.path)
        self.addCleanup(lambda: self.ledger.db.close())

    def see(self, t, state, **kwargs):
        self.ledger.record(dict(gcode_state=state, subtask_name='test', **kwargs),
                           '2026-01-03T11:%02d:%02d+00:00' % divmod(t,60))

    def test_restart_and_stale_ack(self):
        self.see(0,'IDLE')
        self.see(5,'RUNNING')
        before, = self.ledger.batch()['jobs']
        self.see(23,'RUNNING')
        self.ledger.db.close()
        self.ledger = collector.Ledger(self.path)
        self.ledger.record({'gcode_state':'RUNNING'},'2026-01-03T11:10:00+00:00', True)
        self.see(620,'FINISH')
        self.ledger.confirm([[before['id'],before['seq']]])
        end, = self.ledger.batch()['jobs']
        self.assertEqual(end['id'], before['id'])
        self.assertTrue(end['partial'])
        self.assertEqual(end['observedS'],38)
        self.ledger.confirm([[end['id'],end['seq']]])
        self.assertEqual(self.ledger.status()['pending'],0)
        self.assertEqual(self.ledger.db.execute('select count(*) from jobs').fetchone()[0],1)

    def test_two_runs_and_start_in_progress(self):
        self.see(0,'RUNNING',mc_percent=34)
        self.see(5,'CANCELED')
        self.see(8,'RUNNING')
        self.see(33,'FINISH')
        self.see(34,'FINISH')
        a,b = self.ledger.batch()['jobs']
        self.assertTrue(a['initial'] and a['partial'])
        self.assertEqual(a['state'],'CANCELLED')
        self.assertFalse(b['partial'] or b.get('initial'))
        self.assertEqual(b['observedS'],25)
        self.assertNotEqual(a['id'],b['id'])
        with self.assertRaises(ValueError):
            self.ledger.confirm([[a['id'],a['seq']],[]])
        self.assertEqual(self.ledger.status()['pending'],2)

    def test_queue_redaction_and_weight(self):
        self.see(0,'IDLE')
        self.see(15,'RUNNING', task_id='do-not-export', serial='do-not-export')
        with patch.object(collector.slicer,'match_slice', return_value={'estimatedG':3.04}):
            self.ledger.record({'gcode_state':'FINISH'},'2026-01-03T11:00:28+00:00',folder='fake')
        data = self.ledger.batch()
        self.assertNotIn('do-not-export',json.dumps(data))
        self.assertEqual(data['jobs'][0]['estimatedG'],3.04)

    def test_http_guard(self):
        req = object.__new__(collector.Handler)
        req.path, req.command = '/v1/queue','GET'
        req.headers = Message()
        req.headers['Origin'] = collector.SITE
        req.headers['Host'] = f'{collector.HOST}:{collector.PORT}'
        self.assertFalse(req.allowed())
        req.headers['X-Strate-Local'] = '1'
        self.assertTrue(req.allowed())
        req.headers.replace_header('Origin','https://invalid.example')
        self.assertFalse(req.allowed())
        req.headers.replace_header('Origin',collector.SITE)
        req.path = '/secret'
        self.assertFalse(req.allowed())
        req.path = '/v1/queue'
        req.headers['Host'] = 'example.invalid'
        self.assertFalse(req.allowed())

    def test_without_pairing_no_connection(self):
        stop = collector.threading.Event()
        with patch.object(collector.socket, 'create_connection') as connect, patch.object(stop,'wait',side_effect=lambda n: stop.set()):
            collector.listen(self.path.parent,self.ledger,stop)
        connect.assert_not_called()
        self.assertEqual(self.ledger.state,'unpaired')
