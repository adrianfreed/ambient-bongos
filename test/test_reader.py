"""bongos.py: what it makes of the adapter's reports, recorded ones and made-up ones; how it reads them on Linux; what it sends as OSC; what it gives a page,
and what it takes from one. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import http.client
import json
import os
import re
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import bongos  # noqa: E402

SAY = bongos.say
EMPTY = [0, 0, 0x80, 0x80, 0x80, 0x80, 0, 0, 8]
OTHERS = [[0, 0, 0x7e, 0x83, 0x80, 0x81, 0x1c, 0x20, 8], [2, 0, 0x80, 0x80, 0x80, 0x80, 0, 0, 8], [0, 0, 0, 0xff, 0x80, 0x80, 0x1c, 0x20, 8]]     # MADE UP: with sticks


def bongo(socket, buttons=0, mic=9):
    return bytes([socket, buttons & 255, buttons >> 8, 0, 0xff, 0xff, 0, 0, mic, 8])


def recorded(name):
    """A recording as (s, report), each socket's last report again every 8 ms until something changes, as the adapter sends them."""
    line = re.compile(r'\s*([\d.]+) ms\s+socket (\d)\s+(?:first)?\s*((?:[0-9a-f]{2} ?){10})$')
    changes = {}
    with open(os.path.join(HERE, '..', 'recordings', name), encoding='utf-8') as f:
        for m in filter(None, map(line.match, f)):
            changes.setdefault(m[2], []).append((float(m[1]) / 1000, bytes.fromhex(m[3])))
    out = []
    for rows in changes.values():
        for (t, r), (until, _) in zip(rows, rows[1:] + [(rows[-1][0] + 0.1, None)]):
            while t < until - 0.004:
                out.append((t, r))
                t += 0.008
    return sorted(out, key=lambda x: x[0])


class Reader(unittest.TestCase):
    def setUp(self):
        self.said, self.told, self.sent = [], [], []
        bongos.say = lambda *w: self.said.append(' '.join(map(str, w)))
        self.b = bongos.Bongos(self.told.append, lambda *w: self.sent.append(w))
        self.b.came('one')

    def feed(self, r, times=1, key='one'):
        for _ in range(times):
            self.b.report(key, bytes(r))

    def hits(self):
        return [m['hit'] for m in self.told if 'hit' in m]

    def test_the_ordered_recording(self):
        for _, r in recorded('ordered.txt'):
            self.b.report('one', r)
        self.assertEqual([h for n, h in self.hits() if n == 0], [0, 1, 2, 3])
        self.assertEqual([h for n, h in self.hits() if n == 1], [3, 0, 1, 2, 3])
        starts = [m['btn'][0] for m in self.told if 'btn' in m and m['btn'][1][4]]
        self.assertEqual(sorted(starts), [0, 1, 1])
        self.assertEqual([m['sets'] for m in self.told if 'sets' in m], [[1], [0, 1]])

    def test_the_free_playing(self):
        down, struck = {}, []
        for _, r in recorded('random.txt'):                 # counted another way: bits that go up
            w, was = r[1] | r[2] << 8, down.get(r[0], 0)
            struck += [(r[0] - 1, i) for i, b in enumerate((3, 2, 0, 1, 9)) if w >> b & 1 and not was >> b & 1]
            down[r[0]] = w
            self.b.report('one', r)
        self.assertEqual([sum(n == k for n, _ in struck) for k in (0, 1)], [53, 35])      # as recordings/summary.txt has it, Start among them
        self.assertEqual([tuple(h) for h in self.hits()], [s for s in struck if s[1] < 4])
        self.assertEqual([m['sets'] for m in self.told if 'sets' in m], [[0], [0, 1]])
        self.assertEqual(max(m['mic'][1] for m in self.told if 'mic' in m), 129)

    def test_what_is_there(self):
        self.feed([1] + EMPTY, 50)
        self.assertEqual(self.told, [])
        for other in OTHERS:                                # another controller: said once, and left alone
            self.feed([3] + other, 50)
        self.assertEqual((self.told, sum('not bongos' in s for s in self.said)), ([], 1))
        self.feed(bongo(2), 4)
        self.feed([2] + EMPTY)
        self.assertEqual(self.told, [], 'four reports are not enough')
        self.feed(bongo(2, 1), 10)                          # held down when it comes: no strike
        self.assertEqual((self.told[0], self.hits()), ({'sets': [1]}, []))
        self.feed(bongo(2, 0))
        self.feed(bongo(2, 0b1100))                         # both halves of the left drum in one report
        self.assertEqual(self.hits(), [[1, 0], [1, 1]])
        self.feed(bongo(2, 0b1100), 5)
        self.assertEqual(len(self.hits()), 2, 'held down is one strike')
        self.feed([2] + EMPTY, 10)
        self.assertEqual(self.told[-1], {'sets': []})
        for odd in (b'', b'\0' * 10, bytes(9), bytes([5] + EMPTY), bytes([1] * 11)):
            self.b.report('one', odd)
        self.b.report('nobody', bongo(1))

    def test_a_second_adapter(self):
        self.b.came('two')
        self.feed(bongo(4), 9)
        self.feed(bongo(1), 9, 'two')
        self.assertEqual(self.told[-1]['mic'][0], 4)
        self.assertEqual(self.b.sets(), [3, 4])
        self.b.went('one')
        self.assertEqual([m for m in self.told if 'sets' in m][-1], {'sets': [4]})
        self.b.came('three')                                # takes the free number
        self.feed(bongo(2), 9, 'three')
        self.assertEqual(self.b.sets(), [1, 4])
        self.b.went('three')
        self.b.went('two')
        self.b.went('nobody')
        self.assertEqual(self.told[-1], {'sets': []})

    def test_osc(self):
        def read(data):
            self.assertEqual(data[:16], b'#bundle\0' + bytes(7) + b'\1')
            at, out = 16, []
            while at < len(data):
                n, = struct.unpack_from('>i', data, at)
                m, at = data[at + 4:at + 4 + n], at + 4 + n
                self.assertEqual(n % 4, 0)
                address = m[:m.index(b'\0')]
                tags = m[len(address) // 4 * 4 + 4:]
                k = tags.index(b'\0')
                self.assertEqual((tags[:1], set(tags[1:k])), (b',', {ord('i')}))
                out.append((address.decode(), *struct.unpack('>%di' % (k - 1), tags[k // 4 * 4 + 4:])))
            return out
        self.feed(bongo(2), 6)
        self.feed(bongo(2, 0b1100 | 1 << 9, 77))
        self.assertEqual(read(bongos.osc_bundle(*self.sent[-1])), [('/bongo/1/btn', 1, 1, 0, 0, 1), ('/bongo/1/hit', 0), ('/bongo/1/hit', 1), ('/bongo/1/mic', 77)])
        self.assertEqual(len(read(bongos.osc_bundle(1234, (0,) * 5, [], 9))), 2)

    def test_a_name_that_takes_long(self):
        there, know = socket.socket(socket.AF_INET, socket.SOCK_DGRAM), bongos.socket.gethostbyname
        there.bind(('127.0.0.1', 0))
        there.settimeout(5)
        bongos.socket.gethostbyname = lambda name: time.sleep(0.5) or know('127.0.0.1')
        try:
            began, send = time.monotonic(), bongos.osc_to('somewhere', there.getsockname()[1])
            bongos.kept = send
            send(0, (0,) * 5, [], 9)                        # lost, but the bongos have not waited
            self.assertLess(time.monotonic() - began, 0.2)
            time.sleep(0.7)
            send(3, (0,) * 5, [2], 9)
            self.assertIn(b'/bongo/3/hit', there.recv(999))
        finally:
            bongos.socket.gethostbyname = know
            there.close()

    def test_a_full_disk(self):
        class Full:
            def write(self, _):
                raise OSError(28, 'No space left on device')
            flush = write
        stderr, sys.stderr = sys.stderr, Full()
        try:
            SAY('anything')
        finally:
            sys.stderr = stderr

    def test_a_start_asks_nobody_for_a_name(self):
        """Not even for this computer's own: where nobody answers, that takes half a minute."""
        for more in ([], ['--anywhere']):
            code = 'import bongos, socket, sys\nsocket.getfqdn = socket.gethostbyaddr = socket.gethostbyname = socket.getaddrinfo = lambda *a: sys.exit("asked for %s" % (a,))\nbongos.main()'
            p = subprocess.run([sys.executable, '-c', code, '--port', '0', *more, '--try'], cwd=os.path.join(HERE, '..'), capture_output=True, text=True, timeout=20)
            self.assertEqual((p.returncode, p.stderr), (0, ''))

    def test_a_part_that_fails(self):
        for full in ('', 'sys.stderr = open("/dev/null"); '):         # also when the disk is full: a file opened for reading takes nothing either
            p = subprocess.run([sys.executable, '-c', 'import bongos, sys, time; %sp = bongos.start(["sleep", "60"]); print(p.pid, flush=True); bongos.beside(lambda: 1 / 0); time.sleep(9)' % full],
                               cwd=os.path.join(HERE, '..'), capture_output=True, text=True, timeout=8)
            self.assertEqual((p.returncode, 'ZeroDivisionError' in p.stderr), (1, not full))
            with self.assertRaises(ProcessLookupError):
                os.kill(int(p.stdout), 0)

    def test_a_program_that_does_not_end(self):
        class Stuck:                                        # as one is that waits for a device in the kernel
            did = []

            def terminate(self):
                self.did.append('asked')

            def kill(self):
                self.did.append('forced')

            def wait(self, s=1e9):
                if s > 60:
                    raise AssertionError('it would wait for ever')
                raise subprocess.TimeoutExpired('stuck', s)
        self.assertEqual((bongos.end(Stuck()), Stuck.did), (None, ['asked', 'forced']))

    def test_reading_on_linux(self):
        """Its loop, with files in place of the kernel's; test/uhid.py does it with a real kernel."""
        sys_dir, dev_dir = tempfile.mkdtemp(), tempfile.mkdtemp()

        def plug(name, vendor):
            os.makedirs(os.path.join(sys_dir, name, 'device'))
            os.mkfifo(os.path.join(dev_dir, name))
            end = os.open(os.path.join(dev_dir, name), os.O_RDWR)
            with open(os.path.join(sys_dir, name, 'device', 'uevent'), 'wb') as f:
                f.write(b'DRIVER=hid-generic\nHID_ID=0003:%08X:00001846\nHID_NAME=made up \xff\xfe\n' % vendor)
            return end

        def until(there):
            for _ in range(300):
                if there():
                    return
                time.sleep(0.01)
            self.fail('%s %s' % (self.said, self.told[-3:]))
        bongos.LOOK_S, self.b = 0.05, bongos.Bongos(self.told.append)
        other, one = plug('hidraw0', 0x054c), plug('hidraw1', 0x0079)
        threading.Thread(target=bongos.read_linux, args=[self.b, sys_dir, dev_dir], daemon=True).start()
        until(lambda: 'adapter plugged in' in self.said)
        for i in range(8):
            for end in (other, one):
                os.write(end, bongo(3, 1 if i == 7 else 0))
            time.sleep(0.01)
        until(self.hits)
        two = plug('hidraw2', 0x0079)
        until(lambda: 'adapter plugged in, number 2' in self.said)
        os.close(one)                                       # the last one who writes has gone: the end of the file, as when it is pulled out
        until(lambda: 'adapter unplugged' in self.said)
        self.assertEqual((self.hits(), self.told[-1]), ([[2, 2]], {'sets': []}))
        os.close(two)


class Page(unittest.TestCase):
    def setUp(self):
        bongos.say = lambda *w: None
        self.hub, self.asked = bongos.Hub(), []
        self.server = bongos.Server(('127.0.0.1', 0), bongos.make_handler(self.hub))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def ask(self, method, path, body=None, kind='application/json'):
        c = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        c.request(method, path, body, {'Content-Type': kind} if body is not None else {})
        r = c.getresponse()
        return r.status, r.getheader('Content-Type'), r.read()

    def test_files(self):
        for path, kind in (('/', 'text/html'), ('/?go', 'text/html'), ('/page/panel.js', 'text/javascript'), ('/piece/worklet.js', 'text/javascript'), ('/page/vendor/LICENSE-three.txt', 'text/plain')):
            status, given, body = self.ask('GET', path)
            self.assertEqual((status, given.split(';')[0], len(body) > 100), (200, kind, True), path)
        for path in ('/bongos.py', '/README.md', '/page', '/piece/', '/page/../bongos.py', '/page/../recordings/rest.txt', '/piece/../../../../../../etc/hosts.txt', '/../LICENSE', '//etc/passwd', '/page/none.js'):
            self.assertEqual(self.ask('GET', path)[0], 404, path)

    def test_what_a_page_may_ask(self):
        self.hub.player = self.asked.append
        good = [{'go': True}, {'to': 12.5}, {'volume': 0}, {'hit': [0, 3], 'mic': [0, 60]}]
        for m in good:
            self.assertEqual(self.ask('POST', '/do', json.dumps(m))[0], 204, m)
        self.assertEqual([json.loads(a) for a in self.asked], good)
        for m in ({}, [], 1, None, {'go': 1}, {'to': -1}, {'to': 1e9}, {'to': True}, {'volume': 2}, {'volume': float('nan')}, {'hit': [0, 4]}, {'hit': [-1, 0]}, {'hit': 1}, {'mic': [0]}, {'sets': [0]}, {'go': True, 'x': 1}):
            self.assertEqual(self.ask('POST', '/do', json.dumps(m))[0], 400, m)
        for body, kind, path in (('{"go":true}', 'text/plain', '/do'), ('{"go":tr', 'application/json', '/do'), ('{"go":true}' + ' ' * 1000, 'application/json', '/do'), ('{"go":true}', 'application/json', '/')):
            self.assertEqual(self.ask('POST', path, body, kind)[0], 400, body)
        self.assertEqual(len(self.asked), len(good))

    def test_events(self):
        self.hub.tell({'sets': [2]})
        c = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        c.request('GET', '/events')
        r = c.getresponse()

        def line():
            while True:
                text = r.readline()
                if text.startswith(b'data: '):
                    return json.loads(text[6:])
        self.assertEqual(line(), {'here': False, 'volume': 0.7, 'sets': [2]})
        sent = [{'mic': [2, i], 'hit': [2, i % 4]} for i in range(50)]
        for m in sent:
            self.hub.tell(m)
        self.assertEqual([line() for _ in sent], sent)

    def test_those_who_say_nothing_or_too_much(self):
        def said(data):
            with socket.create_connection(('127.0.0.1', self.server.server_port), timeout=3) as s:
                s.sendall(data)
                return s.recv(99)
        self.assertIn(b' 400 ', said(b'POST /do HTTP/1.0\r\nContent-Type: application/json\r\nContent-Length: -1\r\n\r\n'))      # and it does not read until the end
        self.assertIn(b' 400 ', said(b'POST /do HTTP/1.0\r\nContent-Type: application/json\r\nContent-Length: 999\r\n\r\n' + b'[' * 999))
        handler = self.server.RequestHandlerClass
        self.assertTrue(10 < handler.timeout < 60)
        handler.timeout = 0.3
        self.assertEqual(said(b''), b'')                    # let go

    def test_keeping_it_open(self):
        class Program:                                      # nothing is started here: a browser would be, on a Mac
            def __init__(self, command):
                self.command, self.ended = command, False

            def terminate(self):
                self.ended = True
            kill = terminate

            def wait(self, *_):
                return int(self.command[0] == '/usr/bin/pkill' and len(started) > 12)         # 0: there was one, eleven times; 1: there is none

        def until(there):
            for _ in range(300):
                if there():
                    return
                time.sleep(0.01)
            self.fail(started)
        started = []
        bongos.start, bongos.CHROME = lambda command, **_: started.append(Program(command)) or started[-1], '/nowhere/chrome'      # for good: its thread goes on
        bongos.OPEN_S, bongos.GONE_S, bongos.END_S = 0.5, 0.5, 0.1
        self.hub.join()                                     # somebody's own tab is not the one that plays by itself
        threading.Thread(target=bongos.keep_open, args=[self.hub, 'http://127.0.0.1:1/'], daemon=True).start()
        until(lambda: len(started) == 15)                   # caffeinate; the end of a Chrome from before; Chrome, and Chrome again: the page has not come
        self.assertEqual((started[0].command[-1], [p.command[0] for p in started[1:]]), (str(os.getpid()), ['/usr/bin/pkill'] * 12 + [bongos.CHROME] * 2))
        self.assertEqual([p.command[1] for p in started[1:13]], ['-TERM'] * 10 + ['-KILL'] * 2)
        self.assertTrue(any(re.fullmatch(started[1].command[-1], word) for word in started[13].command), 'it would end another Chrome, or none')
        self.assertEqual((started[13].ended, started[14].ended, started[14].command[-1]), (True, False, '--app=http://127.0.0.1:1/?go'))
        self.assertIn('--autoplay-policy=no-user-gesture-required', started[14].command)
        c = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        c.request('GET', '/events?go')
        r = c.getresponse()
        r.readline()
        time.sleep(1.2)
        self.assertEqual(len(started), 15, 'it is there')
        r.close()
        c.close()
        until(lambda: self.hub.tell({'mic': [0, 9]}) or len(started) == 16)       # it has gone, and comes again

    def test_a_page_that_does_not_keep_up_is_let_go(self):
        slow, quick = self.hub.join(), self.hub.join()
        for i in range(bongos.WAITING + 5):
            self.hub.tell({'mic': [0, i % 256]})
            quick.get_nowait()
        self.assertEqual((slow.closed, quick.closed, self.hub.pages), (True, False, [quick]))


class Loudspeaker(unittest.TestCase):
    def test_which(self):
        conf = tempfile.mkdtemp()

        def cards(*those):
            d = tempfile.mkdtemp()
            with open(d + '/cards', 'w') as f:
                for n, (name, driver, plays) in enumerate(those):
                    f.write('%2d [%-15s]: %s - %s\n                      %s at somewhere\n' % (n, name, driver, name, name))
                    os.makedirs('%s/card%d/pcm0%s' % (d, n, 'p' if plays else 'c'))
            return bongos.loudspeaker(d, conf)
        os.environ.pop('XDG_RUNTIME_DIR', None)
        hdmi, socket, usb, microphone, pins = ('vc4hdmi0', 'vc4-hdmi', 1), ('Headphones', 'bcm2835_headpho', 1), ('Device', 'USB-Audio', 1), ('Mic', 'USB-Audio', 0), ('sndrpihifiberry', 'RPi-simple', 1)
        self.assertEqual(cards(hdmi, socket, microphone, usb), 'plughw:CARD=Device')
        self.assertEqual(cards(hdmi, socket, microphone), 'plughw:CARD=Headphones')
        self.assertEqual(cards(hdmi, pins), 'plughw:CARD=sndrpihifiberry')
        self.assertEqual((cards(hdmi), cards(), bongos.loudspeaker('/nowhere')), ('default',) * 3)
        os.environ['XDG_RUNTIME_DIR'] = d = tempfile.mkdtemp()
        open(d + '/pipewire-0', 'w').close()
        self.assertEqual(cards(socket, usb), 'plughw:CARD=Device', 'ALSA does not know the way to PipeWire')
        open(conf + '/99-pipewire-default.conf', 'w').close()
        self.assertEqual(cards(socket, usb), 'default')
        del os.environ['XDG_RUNTIME_DIR']


if __name__ == '__main__':
    unittest.main()
