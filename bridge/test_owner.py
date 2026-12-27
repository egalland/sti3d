"""Vérification en mémoire. Aucun chargement de DLL, aucune ouverture de socket."""

import ctypes
import struct
import unittest
from unittest.mock import patch

if __package__:
    from . import owner
else:
    import owner


CLIENT = ('127.0.0.1', 50331)
SERVER = ('127.0.0.1', 38471)
IP = b'\x7f\x00\x00\x01'


def row(src=CLIENT[1], dst=SERVER[1], pid=101, state=5, local=IP, remote=IP):
    return (struct.pack('<I', state) + struct.pack('!4sHxx4sHxx', local, src, remote, dst)
            + struct.pack('<I', pid))


def packet(*rows):
    return struct.pack('<I', len(rows)) + b''.join(rows)


OUT = row()
IN = row(SERVER[1], CLIENT[1], pid=202)
GOOD = packet(IN, OUT)


class OwnerTests(unittest.TestCase):
    def setUp(self):
        self.data = [GOOD]
        self.sessions = {101: 1, 202: 1}
        self.calls = []
        apis = patch.object(owner, '_apis', return_value=(self.table, self.session))
        pid = patch.object(owner.os, 'getpid', return_value=202)
        self.addCleanup(apis.stop)
        self.addCleanup(pid.stop)
        self.apis = apis.start()
        pid.start()

    def table(self, buf, size, order, family, kind, reserved):
        self.assertEqual((order, family, kind, reserved), (0, 2, 4, 0))
        raw = self.data[0]
        size = ctypes.cast(size, ctypes.POINTER(ctypes.c_uint32)).contents
        if buf is None or size.value < len(raw):
            size.value = len(raw)
            return 122
        size.value = len(raw)
        buf[:len(raw)] = raw
        if len(self.data) > 1:
            self.data.pop(0)
        return 0

    def session(self, pid, output):
        self.calls.append(pid)
        if pid not in self.sessions:
            return 0
        ctypes.cast(output, ctypes.POINTER(ctypes.c_uint32)).contents.value = self.sessions[pid]
        return 1

    def test_exact_connection_both_ends(self):
        self.data = [packet(row(src=51032, pid=456), row(dst=54454, pid=789), OUT, IN)]
        self.assertIs(owner.same_user(CLIENT, SERVER), True)
        self.assertEqual(self.calls, [202, 101])

    def test_reject_bad_endpoints_without_querying_windows(self):
        for bad in (None, (), ('127.0.0.1',), ['127.0.0.1', 5555], ('localhost', 5555),
                    ('127.0.0.2', 5555), ('0.0.0.0', 5555), ('::1', 5555), ('::1', 5555, 0, 0),
                    ('127.0.0.1', -1), ('127.0.0.1', 0), ('127.0.0.1', 65536),
                    ('127.0.0.1', True), ('127.0.0.1', '123')):
            self.assertIs(owner.same_user(bad, SERVER), False)
            self.assertIs(owner.same_user(CLIENT, bad), False)
        self.assertIs(owner.same_user(CLIENT, CLIENT), False)
        self.apis.assert_not_called()

    def test_missing_ambiguous_misdirected_or_closed(self):
        for data in (packet(), packet(IN), packet(OUT), packet(IN, OUT, OUT),
                     packet(IN, IN, OUT), packet(IN, OUT, row(pid=99)),
                     packet(IN, row(pid=0)), packet(IN, row(pid=202)),
                     packet(IN, row(state=2)), packet(IN, row(state=8)),
                     packet(OUT, row(SERVER[1], CLIENT[1], pid=999)),
                     packet(IN, row(local=b'\x7f\x00\x00\x02')),
                     packet(IN, row(remote=b'\x7f\x00\x00\x02'))):
            self.data = [data]
            self.assertIs(owner.same_user(CLIENT, SERVER), False)
        self.assertEqual(self.calls, [])

    def test_recheck_owner_after_query(self):
        for second in (packet(IN, row(pid=404)), packet(IN), packet(OUT)):
            self.data = [GOOD, second]
            self.assertIs(owner.same_user(CLIENT, SERVER), False)

    def test_no_session_no_permission_or_different_session(self):
        for sessions in ({101: 1}, {202: 1}, {202: 2, 101: 3}, {202: 0, 101: 0},
                         {202: 0xffffffff, 101: 0xffffffff}):
            self.sessions = sessions
            self.assertIs(owner.same_user(CLIENT, SERVER), False)

    def test_missing_api_or_invalid_table(self):
        for data in (b'', b'\0' * 3, GOOD[:-1], struct.pack('<I', 0xffffffff) + IN):
            self.data = [data]
            self.assertIs(owner.same_user(CLIENT, SERVER), False)
        for exc in (AttributeError, PermissionError, OSError):
            self.apis.side_effect = exc
            self.assertIs(owner.same_user(CLIENT, SERVER), False)

    def test_buffer_size_and_failure_bounds(self):
        for size, code in ((500, 122), (500, 5), (0xffffffff, 122), (40, 0)):
            def unavailable(buf, count, *rest):
                ctypes.cast(count, ctypes.POINTER(ctypes.c_uint32)).contents.value = size
                self.calls.append(size)
                return code
            self.calls.clear()
            self.apis.return_value = (unavailable, self.session)
            self.assertIs(owner.same_user(CLIENT, SERVER), False)
            self.assertLessEqual(len(self.calls), 4)


if __name__ == '__main__':
    unittest.main()
