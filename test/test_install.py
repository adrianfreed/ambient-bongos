"""install-mac.sh and install-pi.sh, in a home of their own and with stand-ins for the commands that would change this computer: what they would do.
GitHub runs them for real (.github/workflows/check.yml). Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import filecmp
import os
import plistlib
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
NAME = 'io.github.adrianfreed.ambient-bongos'


class Install(unittest.TestCase):
    def setUp(self):
        self.home = os.path.join(tempfile.mkdtemp(), 'some one')        # with a space, as "Application Support" has one
        self.log, self.tools, run = self.home + '.log', self.home + '.tools', self.home + '.run'
        for folder in (self.home, self.tools, run):
            os.mkdir(folder)
        open(run + '/bus', 'w').close()                                 # the user's systemd is up
        for name, does in (('launchctl', '[ "$1" != print ]'), ('systemctl', ''), ('loginctl', ''), ('udevadm', ''), ('apt-get', ''), ('aplay', ''), ('node', 'echo 20'),
                           ('id', 'case $1 in -u) echo 501;; -un) echo someone;; -nG) echo "$GROUPS_";; esac'), ('sudo', 'if [ "$1" = tee ]; then echo "rule $(cat)" >>"$LOG"; fi')):
            self.stand_in(name, does)
        self.env = {**os.environ, 'HOME': self.home, 'LOG': self.log, 'PATH': self.tools + ':' + os.environ['PATH'], 'XDG_RUNTIME_DIR': run, 'GROUPS_': 'someone audio'}

    def stand_in(self, name, does):
        with open(os.path.join(self.tools, name), 'w') as f:
            f.write('#!/bin/sh\necho "%s $*" >>"$LOG"\n%s\n' % (name, does))
        os.chmod(os.path.join(self.tools, name), 0o755)

    def run_it(self, script, *args, fails=False):
        p = subprocess.run([os.path.join(ROOT, script), *args], env=self.env, cwd='/', capture_output=True, text=True)
        self.assertEqual((p.returncode != 0, p.stderr != ''), (fails, fails), p.stderr + p.stdout)
        with open(self.log, 'a+') as f:
            f.seek(0)
            did = [line for line in f.read().splitlines() if not line.startswith(('id ', 'node '))]
        self.log = self.env['LOG'] = self.log + '-'                             # the next one's
        return p.stdout, did

    def same(self, to, *more):
        for name in ('bongos.py', 'piece/play.mjs', 'piece/sound.js', 'page/index.html', 'page/vendor/three.core.js', *more):
            self.assertTrue(filecmp.cmp(os.path.join(ROOT, name), os.path.join(to, name), shallow=False), name)

    @unittest.skipUnless(sys.platform == 'darwin' and os.path.isdir('/Applications/Google Chrome.app'), 'needs a Mac with Chrome')
    def test_mac(self):
        to, agents = self.home + '/Library/Application Support/ambient-bongos', self.home + '/Library/LaunchAgents'
        _, did = self.run_it('install-mac.sh', '--port', '0', '--loud', '60', fails=True)       # no such option: said now, not to a log for ever,
        self.assertEqual((did, os.path.exists(agents)), ([], False))                            # and the one that is running goes on
        for args in (['--volume', '60'], ['--osc', '127.0.0.1:9999'], []):          # and again, over what is there
            args += ['--port', '0']
            _, did = self.run_it('install-mac.sh', *args)
            self.assertEqual([line.split(' ')[1] for line in did], ['bootout', 'print', 'bootstrap'])
            self.same(to + '/program')
            with open(agents + '/%s.plist' % NAME, 'rb') as f:
                agent = plistlib.load(f)
            command = agent['ProgramArguments']
            self.assertEqual(command[1:], [to + '/program/bongos.py', '--open'] + args)
            self.assertTrue(os.access(command[0], os.X_OK) and agent['RunAtLoad'] is True and agent['Label'] == NAME)
            subprocess.run([*command[:2], '--help'], check=True, stdout=subprocess.DEVNULL)
        _, did = self.run_it('install-mac.sh', '--remove')
        self.assertEqual([line.split(' ')[1] for line in did], ['bootout', 'print'])
        self.assertEqual(os.listdir(agents), [])

    def test_pi(self):
        to, unit = self.home + '/.local/share/ambient-bongos', self.home + '/.config/systemd/user/ambient-bongos.service'
        self.stand_in('python3', 'exec "%s" -c \'import runpy, sys; sys.platform = "linux"; sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name="__main__")\' "$@"' % sys.executable)
        _, did = self.run_it('install-pi.sh', '--port', '0', '--loud', '60', fails=True)
        self.assertFalse(os.path.exists(unit) or any('systemctl' in line for line in did), did)
        for args in (['plughw:CARD=Device', '--volume', '60'], ['--anywhere'], []):
            args += ['--port', '0']
            said, did = self.run_it('install-pi.sh', *args)
            self.assertNotIn('group audio', said)
            self.same(to, 'package.json')
            with open(unit) as f:
                text = f.read()
            self.assertEqual(shlex.split(re.search('^ExecStart=(.*)$', text, re.M)[1]), ['/usr/bin/python3', to + '/bongos.py', '--play'] + args)
            self.assertEqual(shlex.split(re.search('^Environment=(.*)$', text, re.M)[1]), ['PATH=%s:/usr/local/bin:/usr/bin:/bin' % self.tools])
            self.assertIn('rule KERNEL=="hidraw*", KERNELS=="0003:0079:1846.*", MODE="0444"', did)
            order = [next(i for i, line in enumerate(did) if part in line) for part in ('--port 0 --try', 'loginctl enable-linger someone', 'systemctl --user stop', to + '/bongos.py', 'tee /etc/udev/rules.d/', 'udevadm control --reload', 'udevadm trigger', 'systemctl --user daemon-reload', 'systemctl --user enable', 'systemctl --user restart')]
            self.assertEqual(order, sorted(order))
        self.env['GROUPS_'] = 'someone plugdev'
        said, did = self.run_it('install-pi.sh', '--port', '0')
        self.assertIn('sudo usermod -aG audio someone', did)
        self.assertIn('group audio', said)
        _, did = self.run_it('install-pi.sh', '--remove')
        self.assertEqual(did, ['systemctl --user disable --now ambient-bongos'])
        if shutil.which('systemd-analyze'):
            subprocess.run(['systemd-analyze', '--user', 'verify', unit], check=True)
        self.plays(to)

    def plays(self, to):
        """The copy that has been installed, also with a node that takes no hints, as Debian 12's: it has to be told what kind of files these are."""
        node, strict = shutil.which('node') or shutil.which('nodejs'), '--no-experimental-detect-module'
        flags = [strict] if subprocess.run([node, strict, '-e', '0'], capture_output=True).returncode == 0 else []
        p = subprocess.Popen([node, *flags, to + '/piece/play.mjs', '48000', '2'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        p.stdin.write(b'{"sets":[0],"go":true}\n')
        p.stdin.flush()
        self.assertEqual(len(p.stdout.read(100000)), 100000)
        p.kill()
        p.communicate()


if __name__ == '__main__':
    unittest.main()
