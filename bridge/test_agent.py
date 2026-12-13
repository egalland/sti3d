"""Offline protocol and transformation tests. No printer connection."""
import io
import json
import tempfile
import unittest
from pathlib import Path

import agent


class Stream:
    def __init__(self, inbound):
        self.data = io.BytesIO(inbound)
        self.sent = []

    def recv(self, count):
        return self.data.read(min(count, 7))

    def sendall(self, blob):
        self.sent.append(blob)


class Tests(unittest.TestCase):
    def test_subscription_only(self):
        topic = agent.mqtt_string('device/TEST/report')
        payload = json.dumps({'print': {'command': 'push_status', 'padding': '.' * 800}}).encode()
        accepted = b'\x20\x02\x00\x00\x90\x03\x00\x01\x00'
        retained = agent.packet(0x31, topic + b'{}')
        stream = Stream(accepted + retained + agent.packet(0x30, topic+payload))
        self.assertEqual(agent.subscribe(stream, 'TEST', 'offline'), topic)
        self.assertEqual([block[0] for block in stream.sent], [0x10,0x82])
        self.assertTrue(stream.sent[1].endswith(topic+b'\x00'))
        self.assertEqual(next(agent.reports(stream, topic)), json.loads(payload)['print'])

    def test_bad_frame(self):
        with self.assertRaises(ConnectionError):
            agent.frame(Stream(b'\xff'*4), b'\x30')
        with self.assertRaises(PermissionError):
            agent.subscribe(Stream(b'\x20\x02\x00\x05'), 'TEST', 'offline')

    def test_redaction(self):
        event = agent.local_status({
            'gcode_state':'RUNNING','mc_percent':31,'mc_remaining_time':128,
            'device':{'identifier':'not_exported'}, 'ipcam':{'url':'not_exported'},
            'gcode_file':'/not_exported/file.gcode?not_exported',
            'ams':{'ams':[{'id':'0','tray':[{'id':'0','tray_type':'PLA','tray_color':'FFAABBFF',
                                              'remain':29, 'tag_uid':'not_exported'}]}]},
            'vir_slot':[{'id':'254','tray_type':'PETG','remain':0}],
            'vt_tray':{'tray_type':'not_exported'},'hms':[{'attr':1,'code':2}]
        }, '2026-01-01T10:00:00+00:00')
        self.assertNotIn('not_exported', json.dumps(event))
        self.assertEqual(event['percent'],31)
        self.assertEqual(event['remainingMin'],128)
        self.assertEqual(event['error'],'HMS 00000001-00000002')
        self.assertEqual(event['trays'][0]['color'],'#FFAABB')
        self.assertEqual(event['trays'][0]['remainingPct'],29)
        self.assertEqual(event['trays'][1]['material'],'PETG')
        self.assertIsNone(event['trays'][1]['remainingPct'])

    def test_confirmations(self):
        history, previous = [], None
        def see(state,at,**kwargs):
            nonlocal previous
            event = agent.local_status({'gcode_state':state, **kwargs},f'2026-01-01T10:{at}+00:00')
            agent.journal(event,history,previous)
            previous = event['state']
            return event
        see('FINISH','00:00')
        self.assertFalse(history)
        see('RUNNING','01:00')
        see('PAUSE','01:15')
        see('RUNNING','01:20')
        see('FINISH','02:00')
        see('FINISH','03:00')
        self.assertEqual(len(history),1)
        self.assertEqual(history[0]['observedMin'],1)
        see('RUNNING','04:00')
        see('FAILED','04:20',print_error=50348044)
        self.assertEqual(history[0]['state'],'CANCELLED')
        see('RUNNING','05:00')
        see('IDLE','06:00')
        self.assertEqual(history[0]['state'],'UNKNOWN')
        see('RUNNING','07:00')
        event = see('FINISH','15:00')
        self.assertEqual(history[0]['state'],'UNKNOWN')
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)/'test.json'
            agent.save(out,event)
            agent.save(out,event)
            self.assertEqual(history,agent.history_from(out))


if __name__ == '__main__':
    unittest.main()
