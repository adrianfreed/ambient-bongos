#!/usr/bin/env python3
"""Ambient bongos: an ambient piece for DK bongos, on a Mac or a Raspberry Pi.

    python3 bongos.py               read the bongos and serve the page, http://127.0.0.1:8090/ ; the page makes the sound
    python3 bongos.py --open        the same, and keep the page open in Chrome, playing at once (Mac)
    python3 bongos.py --play        make the sound here, without a page (Linux: needs node and aplay); the page then shows it
    python3 bongos.py --osc 127.0.0.1:9999      also send what the bongos do as OSC, by UDP

The bongos are Nintendo's for the GameCube, on an HS-WU025 adapter with its switch set to PC: ShanWan's four-socket "Controller Adapter", USB
0079:1846. It is read as macOS (IOKit) or Linux (/dev/hidraw) gives its reports; recordings/README.md says what is in them. Sets are numbered from
0: the socket less one, and 4 more for each further adapter. A set can come and go at any time.

As OSC, a bundle for each report, 125 a second from each set:
    /bongo/N/btn iiiii   1 = held down: left far, left near, right far, right near, Start
    /bongo/N/hit i       once for each drum half that has just been struck: 0..3, its place in /btn; otherwise not there
    /bongo/N/mic i       how loud the microphone hears it, 0..255, about 10 in a quiet room; not the sound itself

Python 3.9 or later, standard library only. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import argparse
import glob
import http.server
import json
import os
import queue
import re
import select
import shutil
import signal
import socket
import socketserver
import struct
import subprocess
import sys
import threading
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))

# ---- parameters, each with its basis --------------------------------------------------------------------------------------------------
ADAPTER = (0x0079, 0x1846)                      # USB vendor and product; this and the next four from recordings/README.md
SOCKETS = 4                                     # report IDs 1..4
BITS = (3, 2, 0, 1, 9)                          # where /btn's five are among the report's 16 buttons
EMPTY = bytes((0x80, 0x80, 0x80, 0x80, 0, 0))   # X Y Z Rz Rx Ry of a socket with nothing in it
CORNER = (0x00, 0xff, 0xff, 0x00)               # X Y Z Rz with bongos in it, which have no sticks
NEAR = 16                                       # how near those have to be: a choice, eight times the 2 seen
STEADY = 5                                      # reports in a row, 40 ms, before a socket counts as filled or as empty: a choice
PORT = 8090                                     # of the page: a choice
WAITING = 500                                   # messages held for a page that is slow, 1 s of four sets; then it is let go, and comes back by itself
LOOK_S = 1                                      # how often Linux is asked for new adapters, and for a better loudspeaker
OPEN_S, GONE_S = 60, 15                         # --open: so long Chrome may take to show the page, and so long the page may be gone: choices
END_S = 5                                       # so long a program may take to end when it is asked to; then by force: a choice
SILENT_S = 10                                   # --play: the player tells 20 times a second how it goes; after so long without a word it, or aplay, hangs: a choice
RATE, WAITS, BUFFER_MS, PERIOD_MS = 48000, 4096, 40, 10     # --play: samples a second; bytes that wait between node and aplay, about 20 ms; and in aplay: choices
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8'}


def say(*what):
    try:
        print(time.strftime('%Y-%m-%d %H:%M:%S'), *what, file=sys.stderr, flush=True)
    except OSError:
        pass                                            # the disk is full, for one: the bongos go on


# ---- other programs, and this one's parts ---------------------------------------------------------------------------------------------
CHILDREN = []
ENDING = threading.Lock()                               # held from the moment on when all of it ends


def start(command, **how):
    p = subprocess.Popen(command, **how)
    CHILDREN.append(p)
    return p


def end(p):
    """Ends a program, by force if it takes too long; gives its exit status, None if not even that ends it."""
    if p in CHILDREN:
        CHILDREN.remove(p)
    for way in (p.terminate, p.kill):
        way()
        try:
            return p.wait(END_S)
        except subprocess.TimeoutExpired:
            pass


def stop(status):
    """All of it ends, and what it has started. Whoever says so second need not: it goes on ending."""
    if ENDING.acquire(blocking=False):
        for p in list(CHILDREN):
            end(p)
        os._exit(status)


def beside(part, *args, **more):
    """Runs a part in a thread of its own. If it fails, all of it ends, and systemd or launchd starts it again: it never goes on without its bongos or its sound."""
    def body():
        try:
            part(*args, **more)
        except BaseException:
            say(traceback.format_exc())
        stop(1)
    threading.Thread(target=body, daemon=True).start()


# ---- what the adapter's reports say ---------------------------------------------------------------------------------------------------
def look(r):
    """What a report's socket seems to hold."""
    if all(abs(a - b) <= NEAR for a, b in zip(r[3:7], CORNER)):
        return 'bongos'
    return '' if r[1] == r[2] == 0 and r[3:9] == EMPTY else 'something else'


class Socket:
    """One socket of an adapter: feed it its reports. holds: '', 'bongos' or 'something else'."""

    def __init__(self):
        self.holds = self.seems = ''
        self.steady = 0
        self.down = (0,) * 5

    def feed(self, r):
        """None if there are no bongos, else (btn, or None if nothing moved, the halves struck, mic)."""
        now = look(r)
        self.steady = self.steady + 1 if now == self.seems else 1
        self.seems = now
        bits = r[1] | r[2] << 8
        down = tuple(bits >> b & 1 for b in BITS)
        if now != self.holds:
            if self.steady >= STEADY:
                self.holds, self.down = now, down       # what is held down when they come is no strike
            return None
        if now != 'bongos':
            return None
        was, self.down = self.down, down
        return (down if down != was else None), [i for i in range(4) if down[i] > was[i]], r[8]


class Bongos:
    """All sets on all adapters. tell(message) gets what happens, as the piece takes it (piece/player.js), and osc(set, btn, hits, mic)."""

    def __init__(self, tell, osc=None):
        self.tell, self.osc = tell, osc
        self.adapters = {}                              # key -> (number, its sockets)
        self.lock = threading.Lock()

    def sets(self):
        return sorted(SOCKETS * k + i for k, sockets in self.adapters.values() for i, s in enumerate(sockets) if s.holds == 'bongos')

    def came(self, key):
        with self.lock:
            taken = {k for k, _ in self.adapters.values()}
            k = next(k for k in range(len(taken) + 1) if k not in taken)
            self.adapters[key] = (k, [Socket() for _ in range(SOCKETS)])
        say('adapter plugged in' + (f', number {k + 1}' if k else ''))

    def went(self, key):
        with self.lock:
            gone = self.adapters.pop(key, None)
            if not gone:
                return
            say('adapter unplugged' + (f', number {gone[0] + 1}' if gone[0] else ''))
            if any(s.holds == 'bongos' for s in gone[1]):
                self.changed()

    def changed(self):
        sets = self.sets()
        say('bongos: ' + (', '.join('set %d' % (n + 1) for n in sets) or 'none'))
        self.tell({'sets': sets})

    def report(self, key, r):
        with self.lock:
            if len(r) != 10 or not 1 <= r[0] <= SOCKETS or key not in self.adapters:
                return
            k, sockets = self.adapters[key]
            s = sockets[r[0] - 1]
            was, n = s.holds, SOCKETS * k + r[0] - 1
            said = s.feed(r)
            if s.holds != was:
                if s.holds == 'something else':
                    say('what is in socket %d is not bongos' % r[0])
                if 'bongos' in (was, s.holds):
                    self.changed()
            if not said:
                return
            btn, hits, mic = said
            first = {'mic': [n, mic]}
            if btn:
                first['btn'] = [n, btn]
            if hits:
                first['hit'] = [n, hits[0]]
            self.tell(first)
            for h in hits[1:]:
                self.tell({'hit': [n, h]})
            if self.osc:
                self.osc(n, s.down, hits, mic)


# ---- reading it on a Mac: IOKit, by way of ctypes ---------------------------------------------------------------------------------------
def read_mac(bongos):
    from ctypes import CDLL, CFUNCTYPE, POINTER, byref, c_char_p, c_int32, c_long, c_uint8, c_uint32, c_void_p, string_at
    io = CDLL('/System/Library/Frameworks/IOKit.framework/IOKit')
    cf = CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')

    def fn(lib, name, gives, *takes):
        f = getattr(lib, name)
        f.restype, f.argtypes = gives, takes
        return f
    text = fn(cf, 'CFStringCreateWithCString', c_void_p, c_void_p, c_char_p, c_uint32)
    number = fn(cf, 'CFNumberCreate', c_void_p, c_void_p, c_long, c_void_p)
    table = fn(cf, 'CFDictionaryCreate', c_void_p, c_void_p, POINTER(c_void_p), POINTER(c_void_p), c_long, c_void_p, c_void_p)
    keys = (c_void_p * 2)(*(text(None, k, 0x08000100) for k in (b'VendorID', b'ProductID')))
    values = (c_void_p * 2)(*(number(None, 3, byref(c_int32(x))) for x in ADAPTER))
    ways = [byref(c_void_p.in_dll(cf, 'kCFTypeDictionary%sCallBacks' % k)) for k in ('Key', 'Value')]
    wanted = table(None, keys, values, 2, *ways)
    manager = fn(io, 'IOHIDManagerCreate', c_void_p, c_void_p, c_uint32)(None, 0)
    fn(io, 'IOHIDManagerSetDeviceMatching', None, c_void_p, c_void_p)(manager, wanted)
    device = CFUNCTYPE(None, c_void_p, c_int32, c_void_p, c_void_p)
    arrives = CFUNCTYPE(None, c_void_p, c_int32, c_void_p, c_uint32, c_uint32, POINTER(c_uint8), c_long)
    came = device(lambda _, __, ___, dev: bongos.came(dev))
    went = device(lambda _, __, ___, dev: bongos.went(dev))
    report = arrives(lambda _, __, dev, ___, ____, data, n: bongos.report(dev, string_at(data, n)))
    fn(io, 'IOHIDManagerRegisterDeviceMatchingCallback', None, c_void_p, device, c_void_p)(manager, came, None)
    fn(io, 'IOHIDManagerRegisterDeviceRemovalCallback', None, c_void_p, device, c_void_p)(manager, went, None)
    fn(io, 'IOHIDManagerRegisterInputReportCallback', None, c_void_p, arrives, c_void_p)(manager, report, None)
    fn(io, 'IOHIDManagerScheduleWithRunLoop', None, c_void_p, c_void_p, c_void_p)(
        manager, fn(cf, 'CFRunLoopGetCurrent', c_void_p)(), c_void_p.in_dll(cf, 'kCFRunLoopDefaultMode'))
    error = fn(io, 'IOHIDManagerOpen', c_int32, c_void_p, c_uint32)(manager, 0)
    if error:
        say('macOS does not let this program read the adapter (IOHIDManagerOpen: 0x%08x)' % (error & 0xffffffff))
    fn(cf, 'CFRunLoopRun', None)()


# ---- reading it on Linux: /dev/hidraw ---------------------------------------------------------------------------------------------------
def read_linux(bongos, sys_dir='/sys/class/hidraw', dev_dir='/dev'):
    ours, told, again = {}, set(), 0                    # file -> name
    while True:
        if time.monotonic() >= again:
            again = time.monotonic() + LOOK_S
            for path in glob.glob(sys_dir + '/hidraw*'):
                name = os.path.basename(path)
                try:
                    with open(path + '/device/uevent', 'rb') as f:
                        if name in ours.values() or b':%08X:%08X' % ADAPTER not in f.read():
                            continue
                    fd = os.open(os.path.join(dev_dir, name), os.O_RDONLY | os.O_NONBLOCK)
                except PermissionError:
                    if name not in told:
                        told.add(name)
                        say('Linux does not let this program read /dev/%s: ./install-pi.sh sets that right' % name)
                    continue
                except OSError:
                    continue                            # it has just gone
                ours[fd] = name
                bongos.came(name)
        for fd in select.select(list(ours), [], [], max(0, again - time.monotonic()))[0]:
            try:
                r = os.read(fd, 64)
            except BlockingIOError:
                continue
            except OSError:
                r = b''
            if r:
                bongos.report(ours[fd], r)
            else:
                os.close(fd)
                bongos.went(ours.pop(fd))


# ---- OSC --------------------------------------------------------------------------------------------------------------------------------
def osc_message(address, *ints):
    pad = lambda b: b + b'\0' * (4 - len(b) % 4)
    return pad(address.encode()) + pad(b',' + b'i' * len(ints)) + struct.pack('>%di' % len(ints), *ints)


def osc_bundle(n, btn, hits, mic):
    out = b'#bundle\0' + struct.pack('>Q', 1)           # 1: at once
    for m in [osc_message('/bongo/%d/btn' % n, *btn)] + [osc_message('/bongo/%d/hit' % n, h) for h in hits] + [osc_message('/bongo/%d/mic' % n, mic)]:
        out += struct.pack('>i', len(m)) + m
    return out


def osc_to(host, port):
    """Gives what sends to there. A name is looked up beside it, not where the bongos are read: that can take seconds, and may have another answer tomorrow."""
    udp, to = socket.socket(socket.AF_INET, socket.SOCK_DGRAM), []
    udp.setblocking(False)

    def find():
        while True:
            try:
                to[:] = [(socket.gethostbyname(host), port)]
            except (OSError, UnicodeError):
                pass                                    # not known, or not just now
            time.sleep(60 if to else 5)

    def send(*what):
        try:
            if to:
                udp.sendto(osc_bundle(*what), to[0])
        except OSError:
            pass                                        # nobody there now
    beside(find)
    return send


# ---- the page ---------------------------------------------------------------------------------------------------------------------------
class Hub:
    """What happens, handed to every page and to the player."""

    def __init__(self):
        self.lock = threading.Lock()
        self.pages, self.sets, self.here, self.player, self.volume = [], [], False, None, 0.7

    def tell(self, message):
        line = json.dumps(message, separators=(',', ':'))
        with self.lock:
            if 'sets' in message:
                self.sets = message['sets']
            if self.player and 'state' not in message:
                self.player(line)
            for q in list(self.pages):
                try:
                    q.put_nowait(line)
                except queue.Full:
                    self.pages.remove(q)
                    q.closed = True

    def join(self, own=False):
        """A page; own: the one that --open opened."""
        q = queue.Queue(WAITING)
        q.closed, q.own = False, own
        with self.lock:
            q.put_nowait(json.dumps({'here': self.here, 'volume': self.volume, 'sets': self.sets}))
            self.pages.append(q)
        say('a page has been opened')
        return q

    def leave(self, q):
        with self.lock:
            if q in self.pages:
                self.pages.remove(q)
        say('a page has gone')


def wanted(m):
    """Whether a message from a page is one of those the player takes."""
    number = lambda x, lo, hi: isinstance(x, (int, float)) and not isinstance(x, bool) and lo <= x <= hi
    pair = lambda x, hi: isinstance(x, list) and len(x) == 2 and number(x[0], 0, 999) and number(x[1], 0, hi)
    tests = {'go': lambda x: isinstance(x, bool), 'to': lambda x: number(x, 0, 900), 'volume': lambda x: number(x, 0, 1), 'hit': lambda x: pair(x, 3), 'mic': lambda x: pair(x, 255)}
    return isinstance(m, dict) and bool(m) and all(k in tests and tests[k](v) for k, v in m.items())


def make_handler(hub):
    class Handler(http.server.BaseHTTPRequestHandler):
        disable_nagle_algorithm = True
        timeout = 30                                    # s: whoever says nothing for so long, or takes nothing, is let go

        def log_message(self, *_):
            pass

        def answer(self, code, kind='text/plain; charset=utf-8', body=b''):
            self.send_response(code)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path, _, query = self.path.partition('?')
            if path == '/events':
                return self.events(query == 'go')
            name = 'page/index.html' if path == '/' else path[1:]
            full = os.path.normpath(os.path.join(HERE, name))
            kind = TYPES.get(os.path.splitext(full)[1])
            if not kind or not full.startswith((os.path.join(HERE, 'page') + os.sep, os.path.join(HERE, 'piece') + os.sep)) or not os.path.isfile(full):
                return self.answer(404, body=b'not here')
            with open(full, 'rb') as f:
                self.answer(200, kind, f.read())

        def events(self, own):
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            q = hub.join(own)
            try:
                while not q.closed:
                    try:
                        lines = [q.get(timeout=10)]
                        while not q.empty():
                            lines.append(q.get_nowait())
                        self.wfile.write(''.join('data: %s\n\n' % l for l in lines).encode())
                    except queue.Empty:
                        self.wfile.write(b':\n\n')      # still there?
            except OSError:
                pass
            finally:
                hub.leave(q)
                self.close_connection = True

        def do_POST(self):
            """What a page asks of the player. As JSON only: another site's page cannot send that without asking first, and is not answered."""
            try:
                n = int(self.headers.get('Content-Length', 0))
                message = json.loads(self.rfile.read(n)) if self.path == '/do' and 0 <= n < 1000 and self.headers.get('Content-Type') == 'application/json' else None
            except (ValueError, RecursionError):
                message = None
            if not wanted(message):
                return self.answer(400, body=b'no')
            with hub.lock:
                if hub.player:
                    hub.player(json.dumps(message))
            self.answer(204)
    return Handler


class Server(http.server.ThreadingHTTPServer):
    def server_bind(self):
        """HTTPServer's own also asks the network for this computer's name: where nobody answered, each start took 35 s (a Mac of GitHub's, 2026-12-28)."""
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


# ---- the sound without a page: piece/play.mjs computes it, aplay plays it ----------------------------------------------------------------
def loudspeaker(asound='/proc/asound', conf='/etc/alsa/conf.d'):
    """The ALSA device to play on, if none is named: where the desktop plays, if there is one with PipeWire and its door for ALSA (the package
    pipewire-alsa), else a USB sound card, else the headphone socket or a card on the pins, else HDMI."""
    if os.path.exists(os.path.join(os.environ.get('XDG_RUNTIME_DIR', '/nowhere'), 'pipewire-0')) and glob.glob(conf + '/*pipewire-default.conf'):
        return 'default'
    try:
        with open(asound + '/cards') as f:
            cards = re.findall(r'^ *(\d+) \[(\S+) *\]: (\S+)', f.read(), re.M)     # " 2 [Device         ]: USB-Audio - USB Audio Device"
    except OSError:
        cards = []
    cards = [(name, driver) for n, name, driver in cards if glob.glob('%s/card%s/pcm*p' % (asound, n))]       # those that play
    for name, driver in sorted(cards, key=lambda c: c[1] != 'USB-Audio'):
        if driver != 'vc4-hdmi':
            return 'plughw:CARD=' + name
    return 'default'


def play(hub, device=None, aplay='aplay', again_s=3, buffer_ms=BUFFER_MS):
    """Keeps the two going, on another loudspeaker when a better one comes or this one goes; again_s: how long after an end they begin again, None: never."""
    node, now = shutil.which('node') or shutil.which('nodejs'), {'volume': hub.volume, 'going': True, 'seconds': 0}
    hub.here = True
    while True:
        out, sound = socket.socketpair()                # and not a pipe: that holds a third of a second, and every strike would be heard so much later
        sound.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, WAITS)
        orders_out, orders_in = os.pipe()
        news_out, news_in = os.pipe()
        for fd in (orders_in, news_in):
            os.set_blocking(fd, False)                  # the player waits for nothing but the loudspeaker, and nothing waits for the player
        on = device or loudspeaker()
        speaker = start([aplay, '-q', '-D', on, '-t', 'raw', '-f', 'S16_LE', '-c', '2', '-r', str(RATE), '--buffer-time=%d' % (buffer_ms * 1000), '--period-time=%d' % (min(PERIOD_MS, buffer_ms / 4) * 1000)], stdin=out)
        player = start([node, os.path.join(HERE, 'piece', 'play.mjs'), str(RATE), str(news_in)], stdin=orders_out, stdout=sound, pass_fds=[news_in])
        out.close()
        sound.close()
        os.close(orders_out)
        os.close(news_in)

        def order(line):
            try:
                os.write(orders_in, line.encode() + b'\n')
            except OSError:
                pass                                    # it is behind, or gone and about to be started again
        with hub.lock:                                  # it goes on where it was
            order(json.dumps({'sets': hub.sets, 'volume': now['volume'], 'to': now['seconds'], 'go': now['going']}))
            hub.player = order
        say('playing on ' + on)
        why, rest, again = 'the sound has stopped', b'', time.monotonic() + LOOK_S
        while True:
            if not select.select([news_out], [], [], SILENT_S)[0]:
                why = 'the sound hangs'
                break
            news = os.read(news_out, 1 << 16)
            if not news:                                # the player has ended, as it does when the loudspeaker does
                break
            *lines, rest = (rest + news).split(b'\n')
            for line in lines:
                try:
                    now = json.loads(line)
                except ValueError:
                    continue                            # only part of it had room
                hub.volume = now['volume']
                hub.tell({'state': now})
            if not device and time.monotonic() > again:
                again = time.monotonic() + LOOK_S
                if loudspeaker() != on:
                    why = 'there is a better loudspeaker'
                    break
        if ENDING.locked():
            return
        with hub.lock:
            hub.player = None
            os.close(orders_in)
        os.close(news_out)
        say('%s (aplay %s, node %s)' % (why, end(speaker), end(player)))
        if again_s is None:
            return
        time.sleep(again_s)


def keep_open(hub, url):
    """The page in a Chrome of its own, which lets it sound without a click. Whenever it is gone, crashed or closed, Chrome starts again."""
    folder = os.path.expanduser('~/Library/Application Support/ambient-bongos/chrome')
    start(['/usr/bin/caffeinate', '-di', '-w', str(os.getpid())])      # as long as this program runs, neither the display nor the Mac goes to sleep
    for i in range(30):                                 # one may be left over, from a program that was killed: its page would play too
        if start(['/usr/bin/pkill', '-KILL' if i >= 10 else '-TERM', '-f', '--', re.escape('--user-data-dir=' + folder)]).wait():
            break                                       # there is none, or none any more
        time.sleep(END_S / 10)
    while True:
        chrome = start([CHROME, '--user-data-dir=' + folder, '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble', '--app=' + url + '?go'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        until = time.monotonic() + OPEN_S
        while time.monotonic() < until:
            if any(q.own for q in list(hub.pages)):
                until = time.monotonic() + GONE_S
            time.sleep(0.2)
        say('the page is not open: Chrome starts again')
        end(chrome)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--port', type=int, default=PORT, help='where the page is served (%(default)s)')
    p.add_argument('--anywhere', action='store_true', help='let other computers on the network open the page too, to watch; with --play also to steer')
    p.add_argument('--open', action='store_true', help='open the page in Chrome, playing at once, again whenever it is gone, and keep the Mac awake (Mac)')
    p.add_argument('--play', nargs='?', const='', metavar='DEVICE', help='make the sound here, on this ALSA device or the one that looks right (Linux)')
    p.add_argument('--buffer', type=int, default=BUFFER_MS, metavar='MS', help='with --play: how much sound waits at the loudspeaker, %(default)s ms; less is sooner, more is safer')
    p.add_argument('--volume', type=int, default=70, metavar='0-100', help='how loud it starts (%(default)s)')
    p.add_argument('--osc', metavar='HOST:PORT', help='also send what the bongos do as OSC')
    p.add_argument('--try', dest='only', action='store_true', help='only say whether it can start like this: the installers ask')
    a = p.parse_args()
    if a.play is not None and not sys.platform.startswith('linux'):
        p.error('--play is for Linux; on a Mac the page makes the sound')
    if a.open and sys.platform != 'darwin':
        p.error('--open is for a Mac')
    host, _, port = (a.osc or 'nobody:0').rpartition(':')
    if not host or not port.isdecimal() or int(port) > 65535:
        p.error('--osc needs a host and a port, for example 127.0.0.1:9999')
    if a.open and not os.path.exists(CHROME):
        sys.exit('--open needs Google Chrome in /Applications')
    if a.play is not None and not (shutil.which('aplay') and (shutil.which('node') or shutil.which('nodejs'))):
        sys.exit('--play needs node and aplay: sudo apt install nodejs alsa-utils')
    hub = Hub()
    hub.volume = min(100, max(0, a.volume)) / 100
    try:
        server = Server(('' if a.anywhere else '127.0.0.1', a.port), make_handler(hub))
    except OSError as e:
        sys.exit('port %d: %s. Is this program running already?' % (a.port, e.strerror))
    if a.only:
        return
    for s in (signal.SIGTERM, signal.SIGINT):
        signal.signal(s, lambda *_: stop(0))
    beside(read_mac if sys.platform == 'darwin' else read_linux, Bongos(hub.tell, osc_to(host, int(port)) if a.osc else None))
    if a.play is not None:
        beside(play, hub, a.play, buffer_ms=a.buffer)
    url = 'http://127.0.0.1:%d/' % server.server_port
    say('the page: ' + url)
    if a.open:
        beside(keep_open, hub, url)
    server.serve_forever()


if __name__ == '__main__':
    main()
