#!/usr/bin/env python3
"""Do the checks notice when something is broken? Copies of this folder with one thing changed in each, and the check that has to fail on it; and for
each check a copy with nothing changed, on which it must not fail.
    python3 test/broken.py                     all but the page's, a minute and a half
    python3 test/broken.py --page 'node {}/test/page.mjs http://127.0.0.1:9222'      the page's, one after the other; {} is the copy
The copies stay in the computer's folder for temporary files. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import concurrent.futures
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile

ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
CHECKS = {'score': ['node', '--test', 'test/score.test.mjs'], 'sound': ['node', '--test', 'test/sound.test.mjs'],
          **{name: ['python3', 'test/test_%s.py' % name, '-f'] for name in ('reader', 'play', 'install')}}
LIMIT_S = 600                                   # many times what the slowest check takes, for a browser may have to be waited for: one that does not end has not passed
BREAKS = [
    # check, what is broken, file, from, to
    ('score', 'a loop is not 15 minutes', 'piece/score.js', 'SWELL * Math.cos(2 * Math.PI * (t + 0.5) / STEPS)', 'SWELL * Math.cos(2 * Math.PI * (t + 0.5) / STEPS) ** 2'),
    ('score', 'fast at the ends, slow in the middle', 'piece/score.js', 'const SWELL = 0.25;', 'const SWELL = -0.25;'),
    ('score', 'a bell that does not fit the loop', 'piece/score.js', '{ every: 105,', '{ every: 100,'),
    ('score', 'another chance in every loop', 'piece/score.js', 'return ((h ^ h >>> 15) >>> 0) / 2 ** 32;', 'return Math.random();'),
    ('score', 'up and down swapped', 'piece/score.js', "share > 0.72 ? 'up' : share < 0.28 ? 'down'", "share > 0.72 ? 'down' : share < 0.28 ? 'up'"),
    ('score', 'left and right swapped', 'piece/score.js', '((right ? 1 : -1) - this.lean)', '((right ? -1 : 1) - this.lean)'),
    ('score', 'E major instead of E minor', 'piece/score.js', '{ root: 4, minor: true,', '{ root: 4, minor: false,'),
    ('score', 'a colour outside D major', 'piece/score.js', '{ root: 9, minor: false, colours: [2, 9]', '{ root: 9, minor: false, colours: [2, 11]'),
    ('score', 'at home in the wrong key', 'piece/score.js', 'lean < 0 ? CHORDS[5] : CHORDS[0]', 'lean < 0 ? CHORDS[0] : CHORDS[5]'),
    ('score', 'the harmony does not hear the drums', 'piece/score.js', 'clamp(REST + 1.4 * this.lean, -1, 1)', 'clamp(REST, -1, 1)'),
    ('score', 'the right drum plays the left one\'s voices', 'piece/score.js', '2 * this.sets.indexOf(set) + right]', '2 * this.sets.indexOf(set)]'),
    ('score', 'voices by the socket', 'piece/score.js', 'this.drums[2 * this.sets.indexOf(set) + right]', 'this.drums[2 * set + right]'),
    ('score', 'the second choir doubles the first', 'piece/score.js', 'return d < 4 ? {', 'return d < 8 ? {'),
    ('score', 'loudness is not heard', 'piece/score.js', 'const HEARD = 0.22;', 'const HEARD = 0;'),
    ('score', 'heard only after the strike', 'piece/score.js', 'const BEFORE_S = 0.02,', 'const BEFORE_S = 0,'),
    ('score', 'never at rest again', 'piece/score.js', 'const HOLD_S = 13,', 'const HOLD_S = 1300,'),
    ('score', 'runs never wider', 'piece/score.js', 'ladder(this.chord.run, band(v, this.energy(v)))', 'ladder(this.chord.run, band(v, 0))'),
    ('score', 'singers deaf to the drums', 'piece/score.js', 'clamp(0.75 * e[v] + 0.15 * e[v ^ 1] + 0.2 * e[(v + 4) % 8] + ', 'clamp('),
    ('score', 'one of two at once is heard', 'piece/score.js', '[...(this.heard.get(set) ?? []).filter(h => now < h.until), {', '[{'),
    ('score', 'one set has two voices', 'piece/score.js', 'd === (n === 1 ? v >> 1 & 1 : v < 2 * n ? v : v % 4)', 'd === v'),
    ('score', 'a drum\'s first voice keeps it all', 'piece/score.js', ' h -= more;', ' h = 0;'),
    ('score', 'only a drum\'s first voice answers', 'piece/score.js', 'const v = this.answers(drum);', 'const v = drum.voices[0];'),
    ('score', 'the microphone opens two singers', 'piece/score.js', 'for (const v of [...this.drums[i].voices, ...this.drums[i + 1].voices])', 'for (const v of [this.drums[i].voices[0], this.drums[i + 1].voices[0]])'),
    ('score', 'a set that comes stops the others', 'piece/score.js', 'lineUp(sets) { this.sets = sets;', 'lineUp(sets) { this.sets = sets; this.runs?.fill(null);'),
    ('sound', 'one side only', 'piece/sound.js', 'R[i] = edge(m.r[j] * h * loud);', 'R[i] = 0;'),
    ('sound', 'a filter that breaks', 'piece/sound.js', 'Math.min(f / rate, 0.45)', 'f / rate + 0.45'),
    ('sound', 'a strike is heard late', 'piece/sound.js', 'this.strike(true, wait, pitch', 'this.strike(true, wait + 0.02 * this.rate, pitch'),
    ('sound', 'left and right swapped', 'piece/sound.js', 'left: Math.cos(turn), right: Math.sin(turn) });', 'left: Math.sin(turn), right: Math.cos(turn) });'),
    ('sound', 'too loud', 'piece/sound.js', '(0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28))', '1.05 * a'),
    ('sound', 'never twice the same', 'piece/sound.js', 'return (this.seed >>> 0) / 2 ** 32;', 'return Math.random();'),
    ('sound', 'it does not stop', 'piece/player.js', 'Math.max(0, level - by / DOWN_S)', 'level'),
    ('sound', 'no volume', 'piece/player.js', 'this.wanted = 2 * volume ** 2;', 'this.wanted = 1;'),
    ('sound', 'nothing to click without bongos', 'piece/player.js', 'score.lineUp(sets.length ? [...sets].sort((a, b) => a - b) : [0])', 'score.lineUp(sets)'),
    ('reader', 'halves in another order', 'bongos.py', 'BITS = (3, 2, 0, 1, 9)', 'BITS = (2, 3, 0, 1, 9)'),
    ('reader', 'one report is enough', 'bongos.py', 'STEADY = 5 ', 'STEADY = 1 '),
    ('reader', 'other controllers are bongos too', 'bongos.py', 'NEAR = 16 ', 'NEAR = 200 '),
    ('reader', 'held down when it comes is a strike', 'bongos.py', 'self.holds, self.down = now, down ', 'self.holds = now '),
    ('reader', 'held down is many strikes', 'bongos.py', 'if down[i] > was[i]]', 'if down[i]]'),
    ('reader', 'the second adapter has the first one\'s numbers', 'bongos.py', 's.holds, SOCKETS * k + r[0] - 1', 's.holds, r[0] - 1'),
    ('reader', 'unplugged, and nobody is told', 'bongos.py', "for s in gone[1]):\n                self.changed()", "for s in gone[1]):\n                pass"),
    ('reader', 'the second of two halves at once is lost', 'bongos.py', 'for h in hits[1:]:', 'for h in []:'),
    ('reader', 'OSC the wrong way round', 'bongos.py', "struct.pack('>%di' % len(ints), *ints)", "struct.pack('<%di' % len(ints), *ints)"),
    ('reader', 'every adapter is read', 'bongos.py', "b':%08X:%08X' % ADAPTER not in f.read()", "not f.read()"),
    ('reader', 'every file is served', 'bongos.py', "not full.startswith((os.path.join(HERE, 'page') + os.sep, os.path.join(HERE, 'piece') + os.sep))", 'False'),
    ('reader', 'other sites may ask', 'bongos.py', " and self.headers.get('Content-Type') == 'application/json'", ''),
    ('reader', 'any time is taken', 'bongos.py', 'number(x, 0, 900)', 'number(x, -9e9, 9e9)'),
    ('reader', 'a slow page is kept', 'bongos.py', '                    q.closed = True', '                    pass'),
    ('reader', 'anybody\'s tab is taken for its own', 'bongos.py', 'any(q.own for q in list(hub.pages))', 'hub.pages'),
    ('reader', 'the page is opened once', 'bongos.py', 'until = time.monotonic() + GONE_S', "until = float('inf')"),
    ('reader', 'the page is opened again and again', 'bongos.py', 'until = time.monotonic() + GONE_S', 'pass'),
    ('reader', 'the Mac falls asleep', 'bongos.py', "start(['/usr/bin/caffeinate', '-di', '-w', str(os.getpid())])", 'pass'),
    ('reader', 'an odd name ends the reader', 'bongos.py', "'/device/uevent', 'rb') as f:\n                        if name in ours.values() or b':", "'/device/uevent') as f:\n                        if name in ours.values() or ':"),
    ('reader', 'a full disk stops it', 'bongos.py', 'file=sys.stderr, flush=True)\n    except OSError:', 'file=sys.stderr, flush=True)\n    except ZeroDivisionError:'),
    ('reader', 'it goes on without one of its parts', 'bongos.py', 'say(traceback.format_exc())\n        stop(1)', 'say(traceback.format_exc())'),
    ('reader', 'nor when the disk is full', 'bongos.py', 'say(traceback.format_exc())', 'traceback.print_exc()'),
    ('reader', 'it waits for ever for one that does not end', 'bongos.py', 'return p.wait(END_S)', 'return p.wait()'),
    ('reader', 'a Chrome from before plays too', 'bongos.py', "    for i in range(30):", "    for i in []:"),
    ('reader', 'a Chrome from before that hangs is waited for', 'bongos.py', "'-KILL' if i >= 10 else '-TERM'", "'-TERM'"),
    ('reader', 'what it has started goes on', 'bongos.py', '        for p in list(CHILDREN):\n            end(p)\n        os._exit(status)', '        os._exit(status)'),
    ('reader', 'the bongos wait for a name', 'bongos.py', '            if to:\n                udp.sendto(osc_bundle(*what), to[0])', '            udp.sendto(osc_bundle(*what), (socket.gethostbyname(host), port))'),
    ('reader', 'it listens for ever to one who sends for ever', 'bongos.py', '0 <= n < 1000', 'n < 1000'),
    ('reader', 'it waits for ever for one who says nothing', 'bongos.py', '        timeout = 30 ', '        timeout = None '),
    ('reader', 'a start waits for a name', 'bongos.py', 'server = Server((', 'server = http.server.ThreadingHTTPServer(('),
    ('reader', 'it plays to PipeWire where ALSA cannot', 'bongos.py', " and glob.glob(conf + '/*pipewire-default.conf')", ''),
    ('reader', 'it plays through HDMI', 'bongos.py', "if driver != 'vc4-hdmi':", 'if True:'),
    ('reader', 'a microphone is a loudspeaker', 'bongos.py', "/pcm*p'", "/pcm*'"),
    ('play', 'much sound waits', 'bongos.py', 'RATE, WAITS, BUFFER_MS, PERIOD_MS = 48000, 4096,', 'RATE, WAITS, BUFFER_MS, PERIOD_MS = 48000, 65536,'),
    ('play', 'once stopped, never again', 'bongos.py', '        time.sleep(again_s)\n', '        return\n'),
    ('play', 'it waits for nobody', 'piece/play.mjs', 'setImmediate(on); ', 'setTimeout(on, 4); '),
    ('play', 'a better loudspeaker is not used', 'bongos.py', 'if loudspeaker() != on:', 'if False:'),
    ('play', 'a loudspeaker that hangs is not noticed', 'bongos.py', '[], [], SILENT_S)[0]', '[], [], 999)[0]'),
    ('play', 'on another loudspeaker it begins at the beginning', 'bongos.py', "'to': now['seconds']", "'to': 0"),
    ('play', 'on another loudspeaker it is as loud as at first', 'bongos.py', "'volume': now['volume'], 'to'", "'volume': 0.7, 'to'"),
    ('play', 'it ends, and its sound goes on', 'bongos.py', 'lambda *_: stop(0))', 'lambda *_: os._exit(0))'),
    ('play', 'asked to end, it says that something went wrong', 'bongos.py', '        if ENDING.locked():\n            return\n', ''),
    ('play', 'asked twice, it stumbles', 'bongos.py', 'for s in (signal.SIGTERM, signal.SIGINT):', 'for s in (signal.SIGTERM,):'),
    ('install', 'the Pi starts it at a login only', 'install-pi.sh', 'loginctl enable-linger', 'loginctl show-user'),
    ('install', 'the adapter stays closed to the user', 'install-pi.sh', 'MODE="0444"', 'MODE="0400"'),
    ('install', 'what is said after the name is lost', 'install-pi.sh', '--play$more', '--play'),
    ('install', 'an old node cannot read it', 'install-pi.sh', '"$here/package.json" ', ''),
    ('install', 'a wrong option is found out too late', 'install-pi.sh', 'python3 "$here/bongos.py" --play "$@" --port 0 --try', ':'),     # never by leaving out --try alone: then it would start
    ('install', 'a port in use is found out later', 'install-pi.sh', 'python3 "$to/bongos.py" --play "$@" --try', ':'),
    ('install', 'a wrong option ends the one that is running', 'install-mac.sh', '"$python" "$here/bongos.py" --open "$@" --port 0 --try', ':'),
    ('install', 'a node of one\'s own is not found', 'install-pi.sh', 'PATH=$(dirname "$(command -v node)"):', 'PATH='),
    ('install', 'nothing is said about the group', 'install-pi.sh', 'echo "You were not in the group audio', ': "You were not in the group audio'),
]
PAGE = [
    ('Play does nothing', 'page/panel.js', "$('go').onclick = () => play(!going);", "$('go').onclick = () => {};"),
    ('clicks do not reach the sound', 'page/panel.js', 'tell({ mic: [n, CLICK], hit: [n, half] });', ''),
    ('halves mixed up', 'page/bongo.js', 'm.userData.half = pads.length;', 'm.userData.half = 3 - pads.length;'),
    ('the page forgets what is plugged in', 'page/panel.js', 'if (m.sets) line(m.sets);', ''),
    ('it steers only its own sound', 'page/panel.js', 'if (here) fetch(', 'if (false) fetch('),
    ('two clicks, two pieces at once', 'page/panel.js', 'await (starting ??= engine()', 'await (starting = engine()'),
    ('it shows a volume that it does not play with', 'page/panel.js', 'if (here || !node) $(', '$('),
    ('it does not say that one can only watch', 'page/panel.js', 'const deaf = !here && !isSecureContext;', 'const deaf = false;'),
    ('a struck half stays dark', 'page/bongo.js', 'if (pads[i]) pads[i].at = Infinity;', ''),
    ('the light is gone before it is drawn', 'page/bongo.js', 'pads[i].at = Infinity;', 'pads[i].at = performance.now();'),
    ('the light stays on', 'page/bongo.js', 'p.at = Math.min(p.at, now);', 'if (p.at > 0) p.at = now;'),
    ('names on the drums', 'page/stage.js', 'from: new THREE.Vector3(0, 1.3, 1)', 'from: new THREE.Vector3(0, 0.5, 1)'),
]


def copy(file='README.md', old='', new=''):
    to = os.path.join(tempfile.mkdtemp(prefix='broken-bongos-'), 'copy')
    big = [os.path.join('page', 'vendor'), 'recordings']
    shutil.copytree(ROOT, to, ignore=lambda d, names: [n for n in names if n in ('.git', 'docs', '__pycache__', 'fm1') or os.path.relpath(os.path.join(d, n), ROOT) in big])
    for name in big:
        os.symlink(os.path.join(ROOT, name), os.path.join(to, name))
    with open(os.path.join(to, file), encoding='utf-8') as f:
        text = f.read()
    if old and text.count(old) != 1:
        return None
    with open(os.path.join(to, file), 'w', encoding='utf-8') as f:
        f.write(text.replace(old, new) if old else text)
    return to


def one(command, what, *change):
    """'' when the check noticed it, or passed where nothing was changed."""
    to = copy(*change)
    if not to:
        return what + ': NOT BROKEN, its text is not there once'
    said = os.path.join(to, '..', 'said.txt')
    with open(said, 'w') as f:
        p = subprocess.Popen([c.replace('{}', to) for c in command], cwd=to, stdout=f, stderr=f, start_new_session=True)
    try:
        failed = p.wait(LIMIT_S)
    except subprocess.TimeoutExpired:
        failed = True
    try:
        os.killpg(p.pid, signal.SIGKILL)        # what a broken copy leaves running
    except OSError:
        pass
    if what:
        return '' if failed else what + ': NOT NOTICED'
    with open(said) as f:
        return 'IT FAILS AS IT IS: ' + ' '.join(command) + ''.join('\n    ' + line.rstrip() for line in f if re.search('FAIL|not ok|Error', line)) if failed else ''


if sys.argv[1:2] == ['--page']:
    results = [one(sys.argv[2].split(), *b) for b in [('',), *PAGE]]
else:
    with concurrent.futures.ThreadPoolExecutor(max(2, (os.cpu_count() or 4) // 2)) as pool:
        results = list(pool.map(lambda b: one(CHECKS[b[0]], *b[1:]), [(name, '') for name in CHECKS] + BREAKS))
print(''.join(r + '\n' for r in results if r) + '%d of %d as they should be' % (results.count(''), len(results)))
sys.exit(any(results))
