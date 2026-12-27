"""Installation simulée dans un dossier temporaire, sans démarrage d'aucun programme."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import install


@unittest.skipUnless(os.name == 'nt', 'Installateur Windows')
class InstallationTests(unittest.TestCase):
    def setUp(self):
        private = tempfile.TemporaryDirectory()
        self.addCleanup(private.cleanup)
        root = Path(private.name) / 'Test démo & local'
        self.source = root / 'source'
        self.home = root / 'données'
        self.menu = root / 'menu'
        self.startup = self.menu / 'démarrage'
        self.app = self.home / 'app'
        self.pythonw = root / 'pythonw.exe'
        for folder in (self.source, self.home, self.startup):
            folder.mkdir(parents=True)
        self.pythonw.write_bytes(b'fictif')
        for name in install.FILES:
            (self.source / name).write_bytes(b'# fictif\n')
        (self.source / 'autre.py').write_bytes(b'# ne pas inclure')
        (self.home / 'pairing.dpapi').write_bytes(b'association fictive')
        (self.home / 'journal.json').write_bytes(b'journal fictif')
        (self.startup / 'autre.lnk').write_bytes(b'autre application')
        self.login = self.startup / install.STARTUP_NAME
        self.marker = self.home / 'disabled'
        self.links = []
        for fn in ('run', 'Popen'):
            mock = patch.object(install.subprocess, fn)
            setattr(self, fn, mock.start())
            self.addCleanup(mock.stop)
        self.run.side_effect = self.fake_shortcuts

    def fake_shortcuts(self, command, **options):
        self.assertIn('-NonInteractive', command)
        self.assertEqual(options['creationflags'], subprocess.CREATE_NO_WINDOW)
        for record in json.loads(options['input']):
            self.links.append(record)
            self.assertEqual(record['exe'], str(self.pythonw))
            self.assertEqual(record['directory'], str(self.app))
            self.assertTrue(record['arguments'].startswith('-I -B "'))
            path = Path(record['path'])
            self.assertIn(path.parent, [self.menu / 'Strate 3D', self.startup])
            path.write_bytes(b'raccourci simule')

    def configure(self, action):
        install.configure(action, self.source, self.home, self.menu, self.startup, self.pythonw)

    def assert_private_files(self):
        self.assertEqual((self.home / 'pairing.dpapi').read_bytes(), b'association fictive')
        self.assertEqual((self.home / 'journal.json').read_bytes(), b'journal fictif')
        self.assertEqual((self.startup / 'autre.lnk').read_bytes(), b'autre application')

    def test_install_disable_enable(self):
        self.configure('install')
        self.assertEqual({p.name for p in self.app.iterdir()}, set(install.FILES))
        self.assertEqual(len(self.links), 5)
        self.assertEqual({p.stem for p in (self.menu / 'Strate 3D').iterdir()}, set(install.MENU))
        self.assertTrue(self.login.is_file())
        self.assertEqual(sum('collector.py' in item['arguments'] for item in self.links), 2)
        self.assertEqual(sum('pairing.py' in item['arguments'] for item in self.links), 1)
        for flag in ('--disable', '--enable'):
            self.assertTrue(any(item['arguments'].endswith(flag) for item in self.links))
        self.Popen.assert_called_once()
        self.assertEqual(self.Popen.call_args.args[0],
                         [str(self.pythonw), '-I', '-B', str(self.app / 'collector.py')])
        self.assertEqual(self.Popen.call_args.kwargs['creationflags'], subprocess.CREATE_NO_WINDOW)
        self.configure('disable')
        self.configure('disable')
        self.assertFalse(self.login.exists())
        self.assertTrue(self.marker.is_file())
        self.Popen.assert_called_once()
        self.assert_private_files()
        self.configure('enable')
        self.assertEqual(len(self.links), 6)
        self.assertEqual(self.Popen.call_count, 2)
        self.assertTrue(self.login.is_file())
        self.assertFalse(self.marker.exists())
        self.assert_private_files()

    def test_incomplete_release(self):
        (self.source / 'collector.py').unlink()
        with self.assertRaises(OSError):
            self.configure('install')
        self.assertFalse(self.app.exists())
        self.run.assert_not_called()
        self.Popen.assert_not_called()
        self.assert_private_files()

    def test_shortcut_failure_keeps_disabled(self):
        self.configure('disable')
        self.run.side_effect = None
        with self.assertRaises(OSError):
            self.configure('install')
        self.assertTrue(self.marker.is_file())
        self.assertFalse(self.login.exists())
        self.Popen.assert_not_called()
        self.assert_private_files()

    def test_cli_default_and_options(self):
        with (patch.object(install, '_folder', return_value=self.menu),
              patch.object(install, 'configure') as manage, patch.object(install.sys, 'stdout', None)):
            for args, action in (([], 'install'), (['--enable'], 'enable'), (['--disable'], 'disable')):
                self.assertEqual(install.main(args), 0)
                self.assertEqual(manage.call_args.args[0], action)


if __name__ == '__main__':
    unittest.main()
