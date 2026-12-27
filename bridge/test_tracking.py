"""Tests hors ligne. Toutes les reprises passent par une sérialisation JSON en mémoire."""

import json
import unittest
from datetime import datetime, timedelta, timezone

if __package__:
    from .tracking import advance
else:
    from tracking import advance


START = datetime(2026, 1, 1, tzinfo=timezone.utc)


def utc(seconds):
    return (START + timedelta(seconds=seconds)).isoformat()


class TrackingTests(unittest.TestCase):
    def setUp(self):
        self.state = None
        self.jobs = {}

    def see(self, t, phase=None, reconnect=False, **delta):
        if phase is not None:
            delta['gcode_state'] = phase
        before = json.dumps([self.state, delta])
        state, changes = advance(self.state, delta, utc(t), reconnect=reconnect)
        self.assertEqual(before, json.dumps([self.state, delta]))
        self.state = json.loads(json.dumps(state, allow_nan=False))
        for job in changes:
            self.assertEqual(set(job), {'id', 'state', 'name', 'plate', 'partial',
                                        'firstSeen', 'lastSeen', 'observedS'})
            self.assertRegex(job['id'], '^[a-f0-9]{32}$')
            self.assertIs(type(job['observedS']), int)
            self.assertGreaterEqual(job['observedS'], 0)
            self.jobs[job['id']] = job
        return changes

    def test_idle_records_and_terminal_replays_do_not_create_attempts(self):
        for i, phase in enumerate(('FINISH', 'FAILED', 'CANCELED', 'IDLE', 'UNKNOWN', None)):
            self.assertEqual(self.see(i, phase, subtask_name='Ancien'), [])
        self.see(9, 'IDLE')
        first, = self.see(10, 'PREPARE', mc_percent=0, gcode_file='Metadata/plate_3.gcode')
        self.assertFalse(first['partial'])
        self.assertEqual(first['plate'], '3')
        self.see(11, 'SLICING')
        self.see(14, 'RUNNING', subtask_name='Test')
        self.assertEqual(self.see(14, 'RUNNING'), [])
        self.see(20, mc_percent=27)
        paused, = self.see(25, 'PAUSED')
        self.assertEqual(paused['state'], 'PAUSE')
        self.see(29, 'RUNNING', gcode_file='Metadata/plate_3.gcode')
        done, = self.see(30, 'FINISH')
        self.assertEqual(done, {**first, 'lastSeen': utc(30), 'observedS': 20,
                                'state': 'FINISH', 'name': 'Test'})
        self.assertEqual(self.see(40, 'FINISH'), [])
        self.assertEqual(self.see(41, reconnect=True), [])
        self.assertEqual(self.see(42, 'FINISH'), [])
        self.assertEqual(len(self.jobs), 1)

    def test_repeated_attempts_same_job_and_file(self):
        for i in range(3):
            job, = self.see(2*i, 'RUNNING', subtask_name='Test', subtask_id='20')
            self.assertEqual(job['observedS'], 0)
            self.see(2*i+1, 'FINISH')
        self.assertEqual(len(self.jobs), 3)

    def test_failure_separate_from_cancellation(self):
        self.see(1, 'RUNNING')
        self.see(2, 'FAILED', print_error=50348044)
        self.see(3, 'RUNNING')
        self.see(4, 'FAILED')
        self.see(5, 'RUNNING')
        self.see(6, mc_print_error_code='0300400C')
        self.see(7, 'FAILED')
        self.see(8, 'RUNNING')
        self.see(9, 'CANCELED')
        self.see(10, 'RUNNING')
        self.see(11, print_error='0300400C')
        self.see(12, print_error=0)
        self.see(13, 'FAILED')
        self.assertEqual([j['state'] for j in self.jobs.values()],
                         ['CANCELLED', 'FAILED', 'CANCELLED', 'CANCELLED', 'FAILED'])

    def test_reconnect_no_duplicate_no_invented_time(self):
        self.see(0, 'IDLE')
        first, = self.see(1, 'RUNNING', task_id='12', subtask_name='Test')
        self.see(5, mc_percent=12)
        self.assertEqual(self.see(7, reconnect=True, mc_percent=40), [])
        self.assertEqual(self.see(8, subtask_name='Test'), [])
        self.see(10, 'RUNNING', task_id=12)
        self.see(15, 'RUNNING', reconnect=True)
        self.see(22, 'PAUSE')
        self.see(1000, 'RUNNING', subtask_name='Test')
        last, = self.see(1010, 'FINISH')
        self.assertEqual(last, {**first, 'observedS': 21, 'lastSeen': utc(1010),
                                'state': 'FINISH', 'partial': True})
        self.assertEqual(len(self.jobs), 1)

    def test_cancellation_reason_after_failed_status(self):
        self.see(0, 'RUNNING', subtask_name='Test')
        failed, = self.see(8, 'FAILED')
        self.assertEqual(self.see(9, mc_percent=10), [])
        corrected, = self.see(11, print_error='0300400C')
        self.assertEqual(corrected, {**failed, 'state': 'CANCELLED'})
        self.assertEqual(len(self.jobs), 1)
        self.assertEqual(self.see(13, print_error='0300400C'), [])
        self.see(15, 'RUNNING')
        self.see(18, 'FAILED')
        self.assertEqual(self.see(19, print_error='0300400C', reconnect=True), [])

    def test_metadata_alone_is_not_an_active_job(self):
        self.see(0, 'RUNNING', subtask_name='A', subtask_id=1)
        missing, = self.see(1, subtask_name='B', subtask_id=2)
        self.assertEqual(missing['state'], 'UNKNOWN')
        self.assertEqual(self.see(2, mc_percent=0), [])
        new, = self.see(3, 'RUNNING')
        self.assertEqual(new['name'], 'B')
        self.assertEqual(new['firstSeen'], utc(3))
        self.see(4, 'FINISH')
        self.assertEqual(self.see(5, subtask_name='B'), [])
        third, = self.see(6, 'PREPARE')
        self.assertEqual(third['name'], '')

    def test_finish_after_gap_never_counts_gap(self):
        self.see(0, 'RUNNING', subtask_name='Test')
        self.see(60, mc_percent=55)
        job, = self.see(121, 'FINISH')
        self.assertTrue(job['partial'])
        self.assertEqual(job['observedS'], 60)

    def test_changed_task_and_missing_terminal_status(self):
        first, = self.see(0, 'RUNNING', subtask_name='Test', subtask_id=5)
        self.assertTrue(first['partial'])
        self.see(5, 'RUNNING')
        missing, second = self.see(7, 'RUNNING', subtask_name='Test', subtask_id=6, reconnect=True)
        self.assertEqual(missing, {**first, 'lastSeen': utc(5), 'state': 'UNKNOWN', 'observedS': 5})
        self.assertNotEqual(second['id'], first['id'])
        self.assertTrue(second['partial'])
        self.assertEqual(second['observedS'], 0)
        self.see(8, 'IDLE')
        self.assertEqual(self.jobs[second['id']], {**second, 'state': 'UNKNOWN'})
        self.see(9, 'FINISH')
        self.assertEqual(len(self.jobs), 2)

    def test_changed_name_or_plate_and_conflicting_terminal(self):
        self.see(0, 'RUNNING', subtask_name='A')
        missing, _ = self.see(4, 'RUNNING', subtask_name='B', gcode_file='plate_7.gcode')
        self.assertEqual(missing['state'], 'UNKNOWN')
        _, third = self.see(5, 'RUNNING', gcode_file='plate_8.gcode', subtask_id=24)
        self.assertEqual(third['plate'], '8')
        missing, = self.see(6, 'FINISH', subtask_id=25)
        self.assertEqual(missing['state'], 'UNKNOWN')
        self.assertEqual(len(self.jobs), 3)

    def test_interrupted_clock_and_fractional_intervals(self):
        self.see(0, 'IDLE')
        self.see(1, 'RUNNING')
        self.see(1.7)
        self.see(2.4)
        self.assertEqual(self.see(1, 'FINISH'), [])
        self.see(5, 'RUNNING')
        job, = self.see(5.6, 'FINISH')
        self.assertEqual(job['observedS'], 2)
        self.assertTrue(job['partial'])

    def test_private_metadata_is_not_serialized(self):
        marker = 'SECRET'
        job, = self.see(0, 'RUNNING', subtask_name={'bad': marker},
                        task_id=marker, subtask_id=marker, serial=marker, ip=marker,
                        ams={'ams': [{'tray': [{'tag_uid': marker}]}]},
                        gcode_file=f'https://{marker}/plate_1.gcode?token={marker}',
                        device={'serial': marker}, command='push_status', access_code=marker)
        self.assertNotIn(marker, json.dumps([self.state, job]))
        self.assertEqual((job['name'], job['plate']), ('plate_1.gcode', '1'))
        self.assertNotIn(marker, json.dumps(self.see(4, marker)))
        self.assertNotIn(marker, json.dumps(self.state))

    def test_require_utc(self):
        with self.assertRaises(ValueError):
            advance(None, {}, '2026-01-01T10:00:00')
        _, jobs = advance(None, {'gcode_state': 'INIT'}, '2026-01-01T10:00:00Z')
        self.assertEqual(len(jobs), 1)


if __name__ == '__main__':
    unittest.main()
