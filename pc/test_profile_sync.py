"""Vérifie le relais hors ligne avec données fictives et lancement simulé."""

from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch
import uuid

with patch.object(sys, 'path', [str(Path(__file__).resolve().parents[1] / 'bridge'), *sys.path]):
    import profile_sync as sync


NOW = 1_800_000_000


def stamp(age=0):
    return datetime.fromtimestamp(NOW - age, timezone.utc).isoformat().replace('+00:00', 'Z')


class DispatcherTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name) / 'pc'
        self.base.mkdir()
        self.job = {
            'id': str(uuid.uuid4()), 'source': 'Externe 2', 'at': stamp(5),
            'before': 'PETG #123456', 'beforeProfileId': 'GFG00', 'brand': 'ATELIER',
            'material': 'PLA Matte', 'color': '#abcdef', 'after': 'PLA MATTE #ABCDEF'
        }
        self.row = {'slot': 'Externe 2', 'at': stamp(3), 'material': 'PETG', 'color': '#123456',
                    'writable': True, 'profileId': 'GFG00'}
        self.write()
        self.clock = self.mock('profile_sync.time.time', return_value=NOW)
        self.launch = self.mock('profile_sync.subprocess.run')
        self.launch.return_value.returncode = 0
        self.start = self.mock('profile_sync.subprocess.Popen')
        self.child = self.start.return_value
        self.child.stdout.readline.return_value = 'READY\n'
        self.child.wait.return_value = 0
        self.resolve = self.mock('profile_sync.resolve_named_preset',
                                 return_value=('Atelier PLA Matte', {'tray_info_idx': 'P1234567'}))

    def mock(self, name, **options):
        stub = patch(name, **options)
        self.addCleanup(stub.stop)
        return stub.start()

    def write(self, **changes):
        content = {'at': stamp(2), 'phase': 'FINISH', 'error': None, 'partial': False, 'trays': [self.row]}
        (self.base.parent / 'direct.json').write_text(json.dumps({**content, **changes}), encoding='utf-8')

    def check(self, state, **changes):
        job = {**self.job, 'id': str(uuid.uuid4()), **changes}
        self.assertEqual(sync.execute(job, self.base), {'id': job['id'], 'state': state})

    def test_exact_arguments_no_shell_and_no_replay(self):
        self.assertIsNone(sync.latest(self.base))
        target = {'id': self.job['id'], 'state': 'sent'}
        self.assertEqual(sync.execute(self.job, self.base), target)
        self.assertEqual(sync.latest(self.base), target)
        self.assertEqual(sync.execute({**self.job, 'source': 'A2'}, self.base), target)
        self.launch.assert_called_once()
        args, kwargs = self.launch.call_args
        self.assertEqual(args[0], [str(self.base.resolve() / 'StudioProfile.exe'), 'Externe 2',
                                   'PETG #123456', 'GFG00', 'Atelier PLA Matte', '#ABCDEF', 'P1234567'])
        self.assertIs(kwargs['shell'], False)
        self.assertEqual(kwargs['timeout'], 35)
        self.assertEqual(kwargs['creationflags'], 0x08000000)

    def test_ams_mapping_without_prior_id(self):
        self.write(phase='IDLE', trays=[{**self.row, 'slot': 'AMS 1 · 2', 'profileId': None}])
        self.check('sent', source='A2', beforeProfileId='')
        self.assertEqual(self.launch.call_args.args[0][1:4], ['A2', 'PETG #123456', ''])

    def test_bad_jobs(self):
        for changes in [{'after': 'PLA #ABCDEF'}, {'color': 'FFF'}, {'source': 'Externe 1'},
                        {'source': 'B1'}, {'source': 'A0'}, {'source': []}, {'beforeProfileId': '???'},
                        {'before': 'OTHER'}, {'brand': '/path'}, {'material': 'PLA\n'}, {'brand': None}]:
            with self.subTest(changes=changes):
                self.check('blocked', **changes)
        for job in [None, {}, {'id': 'not-valid'}, {'id': self.job['id'].replace('-', '')}]:
            self.assertEqual(sync.execute(job, self.base), {'id': '', 'state': 'blocked'})
        self.launch.assert_not_called()
        self.resolve.assert_not_called()

    def test_unknown_profile_or_modified_relay(self):
        self.resolve.side_effect = ValueError()
        self.check('preset')
        self.resolve.side_effect = None
        for row in [{'color': '#123455'}, {'material': 'PLA'}, {'profileId': 'GFG02'}, {'slot': 'Externe 1'}]:
            self.write(trays=[{**self.row, **row}])
            self.check('changed')
        self.write(trays=[self.row, self.row])
        self.check('changed')
        self.launch.assert_not_called()

    def test_busy_or_protected(self):
        for change in [{'phase': 'RUNNING'}, {'phase': 'PAUSE'}, {'phase': 'UNKNOWN'},
                       {'partial': True}, {'error': '00000100'}, {'trays': None}]:
            self.write(**change)
            self.check('blocked')
        for change in [{'tagRef': '1' * 32}, {'writable': 1}, {'writable': False}, {'writable': None}]:
            self.write(trays=[{**self.row, **change}])
            self.check('blocked')
        self.launch.assert_not_called()

    def test_expired_request_and_reports(self):
        for date in (stamp(90), stamp(-60), 'invalid', '2020-01-01T22:22:22', None):
            self.check('expired', at=date)
        self.write(at=stamp(18))
        self.check('expired')
        self.write(trays=[{**self.row, 'at': stamp(18)}])
        self.check('expired')
        self.launch.assert_not_called()

    def test_atomic_claim_survives_interrupted_call(self):
        self.launch.side_effect = KeyboardInterrupt()
        with self.assertRaises(KeyboardInterrupt):
            sync.execute(self.job, self.base)
        self.launch.side_effect = None
        self.assertEqual(sync.execute(self.job, self.base)['state'], 'blocked')
        self.launch.assert_called_once()

    def test_timeout_and_return_codes(self):
        for code, state in ((2, 'studio'), (3, 'changed'), (4, 'preset'), (99, 'blocked')):
            self.launch.return_value.returncode = code
            self.check(state)
            self.assertEqual(sync.latest(self.base)['state'], state)
        self.launch.side_effect = subprocess.TimeoutExpired('fixture', 35)
        self.check('expired')
        self.launch.side_effect = FileNotFoundError()
        self.check('blocked')

    def test_confirm_after_explicit_authorization(self):
        auth = Mock(return_value=True)
        expected = {'id': self.job['id'], 'state': 'sent'}
        self.assertEqual(sync.execute(self.job, self.base, authorize=auth), expected)
        self.assertEqual(sync.execute(self.job, self.base, authorize=auth), expected)
        auth.assert_called_once_with(self.job)
        self.start.assert_called_once()
        options = self.start.call_args.kwargs
        self.assertIs(options['shell'], False)
        self.assertEqual(options['creationflags'], 0x08000000)
        self.assertEqual(options['stdin'], subprocess.PIPE)
        self.assertEqual(options['stdout'], subprocess.PIPE)
        self.assertEqual(options['encoding'], 'ascii')
        self.child.stdin.write.assert_called_once_with('CONFIRM\n')
        self.child.stdin.flush.assert_called_once()
        self.child.kill.assert_not_called()
        self.launch.assert_not_called()

    def test_no_ready_no_authorization_and_no_success(self):
        auth = Mock(return_value=True)
        for line, code, result in [('', 2, 'studio'), ('', 3, 'changed'), ('', 4, 'preset'),
                                   ('', 0, 'blocked'), ('READY', 0, 'blocked'), ('?', 9, 'blocked')]:
            self.child.stdout.readline.return_value = line
            self.child.wait.return_value = code
            job = {**self.job, 'id': str(uuid.uuid4())}
            self.assertEqual(sync.execute(job, self.base, auth)['state'], result)
        auth.assert_not_called()
        self.child.stdin.write.assert_not_called()

    def test_authorization_fails_closed(self):
        for auth, expected in [(Mock(return_value=False), 'changed'), (Mock(return_value=1), 'blocked'),
                               (Mock(return_value=None), 'blocked'), (Mock(side_effect=RuntimeError()), 'blocked')]:
            self.child.stdin.write.reset_mock()
            job = {**self.job, 'id': str(uuid.uuid4())}
            self.assertEqual(sync.execute(job, self.base, auth)['state'], expected)
            self.child.stdin.write.assert_called_once_with('CANCEL\n')

    def test_machine_change_before_ready_prevents_authorization(self):
        def ready(_):
            self.write(trays=[{**self.row, 'profileId': 'GFG02'}])
            return 'READY\n'
        self.child.stdout.readline.side_effect = ready
        auth = Mock(return_value=True)
        self.assertEqual(sync.execute(self.job, self.base, auth)['state'], 'changed')
        self.child.stdin.write.assert_called_once_with('CANCEL\n')
        auth.assert_not_called()

    def test_machine_change_while_waiting_for_authorization(self):
        def authorize(_):
            self.write(phase='RUNNING')
            return True
        self.assertEqual(sync.execute(self.job, self.base, authorize)['state'], 'blocked')
        self.child.stdin.write.assert_called_once_with('CANCEL\n')

    def test_stale_on_authorization(self):
        def authorize(_):
            self.clock.return_value += 86
            return True
        self.assertEqual(sync.execute(self.job, self.base, authorize)['state'], 'expired')
        self.child.stdin.write.assert_called_once_with('CANCEL\n')

    def test_timeout_waiting_for_authorization_kills_child(self):
        stop = threading.Event()
        self.child.kill.side_effect = stop.set
        def authorize(_):
            return stop.wait(2)
        with patch.object(sync, '_TIMEOUT', 0.1):
            self.assertEqual(sync.execute(self.job, self.base, authorize)['state'], 'expired')
        self.child.kill.assert_called_once()
        self.child.stdin.write.assert_not_called()

    def test_timeout_waiting_for_exit_kills_child(self):
        self.child.wait.side_effect = [subprocess.TimeoutExpired('fixture', 35), -1]
        self.assertEqual(sync.execute(self.job, self.base, lambda _: True)['state'], 'expired')
        self.child.kill.assert_called_once()
        self.assertEqual(self.child.wait.call_count, 2)

    def test_replay_after_ttl_still_expires(self):
        self.assertEqual(sync.execute(self.job, self.base)['state'], 'sent')
        self.clock.return_value += sync._TTL + 1
        self.assertIsNone(sync.latest(self.base))
        self.assertEqual(sync.execute(self.job, self.base)['state'], 'expired')
        self.launch.assert_called_once()

    def test_missing_or_unreadable_state(self):
        (self.base.parent / 'direct.json').write_text('{', encoding='utf-8')
        self.check('blocked')
        (self.base / sync._DATABASE).write_bytes(b'unreadable')
        self.assertIsNone(sync.latest(self.base))
        self.check('blocked')
        self.launch.assert_not_called()


if __name__ == '__main__':
    unittest.main()
