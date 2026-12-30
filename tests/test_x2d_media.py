"""Contrôles hors ligne du lecteur X2D avec des trames et médias fictifs."""
import hashlib
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch, MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'pc'))
import x2d_media as media


MP4 = b'\0\0\0\x18ftypisomExample'
VIDEO = dict(path='/userdata/media/timelapse/demo.mp4', name='demo.mp4',
             time=1000, size=len(MP4), duration_ms=1000, subtask_id='42')
MODEL = dict(path='/userdata/model/history/demo.gcode.3mf',
             name='demo.gcode.3mf', time=2000, size=8192)


def frame(channel, body, chunk=b''):
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    if chunk:
        body += b'\n\n' + chunk
    return struct.pack('<IIII', len(body), 0x7f00013f | channel << 16, 1, 0) + body


def response(sequence, command, reply=None, result=0, chunk=b''):
    return frame(2, dict(mtype=12289, sequence=sequence, cmdtype=command, reply=reply, result=result), chunk)


def video_response(*, data=MP4, offset=8, checksum=None):
    if checksum is None:
        checksum = hashlib.md5(data, usedforsecurity=False).hexdigest()
    a = dict(size=8, total=len(data), offset=0)
    b = dict(size=len(data)-8, total=len(data), offset=offset, file_md5=checksum)
    return response(1, 4, a, 1, data[:8]) + response(1, 4, b, 0, data[8:])


class Socket:
    def __init__(self, data):
        self.data = data
        self.sent = []

    def recv(self, n):
        out = self.data[:min(n, 9)]
        self.data = self.data[len(out):]
        return out

    def sendall(self, packet):
        self.sent.append(packet)


class MediaTests(unittest.TestCase):
    def test_only_read_commands(self):
        sock = Socket(b'')
        camera = media._Channel(sock)
        for command in (3, 5, 6, 4096):
            with self.assertRaises(ValueError):
                list(camera._exchange(command))
        self.assertEqual(sock.sent, [])

    def test_disabled_does_not_connect(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(media.socket, 'create_connection') as tcp:
            (Path(folder) / 'disabled').touch()
            with self.assertRaises(PermissionError), media.connect(folder):
                self.fail()
            tcp.assert_not_called()

    def test_different_certificates_never_send_code(self):
        config = dict(ip='localhost', serial='printer.test', code='12345678')
        tls = MagicMock()
        ftps = MagicMock()
        stream = MagicMock()
        tls.wrap_socket.side_effect = [ftps, stream]
        ftps.__enter__.return_value = ftps
        stream.__enter__.return_value = stream
        ftps.getpeercert.return_value = b'first'
        stream.getpeercert.return_value = b'second'
        with (tempfile.TemporaryDirectory() as folder,
              patch.object(media, '_pairing', return_value=config),
              patch.dict(media.os.environ, {'ProgramFiles':folder}),
              patch.object(media.ssl, 'SSLContext', return_value=tls),
              patch.object(media.socket, 'create_connection'),
              self.assertRaises(media.ssl.SSLError), media.connect(folder)):
            self.fail()
        stream.sendall.assert_not_called()
        for call in tls.wrap_socket.call_args_list:
            self.assertEqual(call.kwargs['server_hostname'], config['serial'])

    def test_login_refused(self):
        sock = Socket(frame(1, b'\x01\0\0\0'))
        with self.assertRaises(PermissionError):
            media._Channel(sock)._login('12345678')
        self.assertEqual(len(sock.sent), 1)

    def test_list_skips_incomplete_duplicates_and_stale_responses(self):
        rows = [VIDEO, dict(VIDEO, duration_ms=0), dict(VIDEO, time=1998),
                dict(VIDEO, path='/userdata/private/demo.mp4'), None]
        usb = dict(VIDEO, path='/media/usb0/timelapse/demo.mp4')
        sock = Socket(response(0, 256) + response(1, 1, dict(file_lists=rows))
                      + response(2, 1, dict(file_lists=[usb])))
        with patch.object(media.time, 'time', return_value=2000):
            self.assertEqual(media._Channel(sock).timelapses(), [VIDEO])
        self.assertEqual([json.loads(packet[16:])['req']['storage'] for packet in sock.sent],
                         ['internal', 'external'])

    def test_no_usb(self):
        data = response(1, 1, dict(file_lists=[VIDEO])) + response(2, 1, result=17)
        self.assertEqual(media._Channel(Socket(data)).timelapses(), [VIDEO])

    def test_models_excludes_factory(self):
        factory = dict(MODEL, path='/userdata/model/bbl/demo.gcode.3mf')
        sock = Socket(response(1, 1, dict(file_lists=[factory, MODEL])))
        self.assertEqual(media._Channel(sock).models(), [MODEL])

    def test_exact_images(self):
        a, b = b'\xff\xd8\xffjpg', b'\x89PNG\r\n\x1a\nimage'
        paths = [VIDEO['path'] + '#thumbnail', MODEL['path'] + '#Metadata/plate_2.png']
        sock = Socket(response(1, 2, dict(path=paths[0], size=len(a)), chunk=a)
                      + response(2, 2, dict(path=paths[1], size=len(b)), chunk=b))
        camera = media._Channel(sock)
        self.assertEqual(camera.thumbnail(VIDEO), a)
        self.assertEqual(camera.plate(MODEL, 2), b)
        self.assertEqual([json.loads(p[16:])['req']['paths'][0] for p in sock.sent], paths)

    def test_bad_image_or_path(self):
        for path, chunk in [('other', b'\xff\xd8\xff'), (VIDEO['path']+'#thumbnail', b'html')]:
            data = response(1, 2, dict(path=path, size=len(chunk)), chunk=chunk)
            with self.assertRaises(ValueError):
                media._Channel(Socket(data)).thumbnail(VIDEO)

    def test_malformed_input_is_rejected_before_io(self):
        sock = Socket(b'')
        camera = media._Channel(sock)
        for name in ('../demo.mp4', 'demo#.mp4', 'demo\\test.mp4', 'test\n.mp4', 'demo.txt'):
            item = dict(VIDEO, name=name, path='/userdata/media/timelapse/' + name)
            with self.assertRaises(ValueError):
                camera.thumbnail(item)
        with self.assertRaises(ValueError):
            camera.download(dict(VIDEO, size=media.MAX_VIDEO + 1))
        with self.assertRaises(ValueError):
            camera.plate(MODEL, '../1')
        self.assertEqual(sock.sent, [])

    def test_download(self):
        self.assertEqual(media._Channel(Socket(video_response())).download(VIDEO), MP4)

    def test_corruption_overlap_and_bad_container(self):
        for payload in (video_response(offset=6), video_response(checksum='00'),
                        video_response(data=b'x' * len(MP4))):
            with self.assertRaises(ValueError):
                media._Channel(Socket(payload)).download(VIDEO)

    def test_interrupt_and_incomplete(self):
        with self.assertRaises(InterruptedError):
            media._Channel(Socket(video_response())).download(VIDEO, active=lambda: False)
        with self.assertRaises(EOFError):
            media._Channel(Socket(video_response()[:-2])).download(VIDEO)

    def test_excessive_frame(self):
        with self.assertRaises(ValueError):
            media._Channel(Socket(struct.pack('<IIII', 5_000_000, 0x2013f, 0, 0))).download(VIDEO)


if __name__ == '__main__':
    unittest.main()
