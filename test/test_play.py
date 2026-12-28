"""bongos.py --play with a stand-in for the loudspeaker (speaker.py): does it play, how late is a strike heard, does it keep up, and does it begin again after the
loudspeaker has gone, hangs, or a better one has come; and does it leave nothing behind. Needs node. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import array
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import bongos  # noqa: E402

SPEAKER = os.path.join(HERE, 'speaker.py')


def sound(path):
    a = array.array('h')
    with open(path, 'rb') as f:
        data = f.read()
    a.frombytes(data[:len(data) // 4 * 4])
    return a


@unittest.skipUnless(shutil.which('node') or shutil.which('nodejs'), 'needs node')
class Play(unittest.TestCase):
    def setUp(self):
        self.dir, self.said, self.hub = tempfile.mkdtemp(), [], bongos.Hub()
        bongos.say = lambda *w: self.said.append(' '.join(map(str, w)))

    def run_for(self, name, seconds, strikes=(), again_s=None):
        """What was played, and at what frame it was playing at each strike."""
        path, at, self.hub = os.path.join(self.dir, name), [], bongos.Hub()
        os.environ['SPEAKER_OUT'] = path
        self.hub.tell({'sets': [0]})
        threading.Thread(target=bongos.play, args=[self.hub, 'none', SPEAKER, again_s], daemon=True).start()
        while not os.path.exists(path + '.times') or not os.path.getsize(path + '.times'):
            time.sleep(0.01)
        began = time.monotonic()
        for t in strikes:
            time.sleep(max(0, began + t - time.monotonic()))
            at.append(time.monotonic())
            self.hub.tell({'mic': [0, 120], 'hit': [0, 1]})
        time.sleep(max(0, began + seconds - time.monotonic()))
        with open(path + '.times') as f:
            starts = [float(x) for x in f]
        with open(path + '.late') as f:
            self.late = 1000 * float(f.read())
        with open(path + '.pid') as f:
            os.kill(int(f.read()), signal.SIGTERM)                  # the loudspeaker goes
        return sound(path), [(t - starts[0]) * bongos.RATE for t in at], starts

    def steady(self, name, seconds, strikes=()):
        """The same, without a gap: once in three times, for other programs may take the computer's time for a moment. What the player does wrong it does each time."""
        late = 0
        for k in range(3):
            played, at, starts = self.run_for('%s-%d' % (name, k), seconds, strikes)
            if len(starts) == 1:
                return played, at
            late = max(late, self.late)
            print('it ran dry %d times, and the computer was up to %.0f ms late' % (len(starts) - 1, self.late), file=sys.stderr)
        if late > 10:
            self.skipTest('this computer wakes its programs up to %.0f ms too late: nothing can be said here about how steadily it plays' % late)
        self.fail('it runs dry')

    def first(self, a):
        return next(i for i, x in enumerate(a) if x)

    def test_a_strike_is_heard_soon(self):
        quiet, _ = self.steady('quiet', 3)
        struck, at = self.steady('struck', 3, [2])
        a, b = self.first(quiet), self.first(struck)
        same = next(i for i in range(min(len(quiet) - a, len(struck) - b)) if quiet[a + i] != struck[b + i])
        late = ((b + same) / 2 - at[0]) / bongos.RATE
        print('a strike is heard %.0f ms after its report, of which %d ms wait in the loudspeaker\'s buffer' % (1000 * late, bongos.BUFFER_MS), file=sys.stderr)
        self.assertGreater(late, bongos.BUFFER_MS / 1000 * 0.8)
        self.assertLess(late, 0.08)

    def test_it_keeps_up_with_hard_playing(self):
        played, _ = self.steady('hard', 8, [i / 12 for i in range(90)])
        self.assertGreater(max(map(abs, played)), 8000)
        self.assertGreater(len(played) / 2 / bongos.RATE, 7.9)

    def test_it_begins_again(self):
        self.run_for('again', 1, again_s=0.2)
        for _ in range(60):
            time.sleep(0.1)
            if sum(s.startswith('playing on') for s in self.said) > 1:
                break
        self.assertTrue(any('the sound has stopped' in s for s in self.said), self.said)
        self.assertGreaterEqual(sum(s.startswith('playing on') for s in self.said), 2, self.said)

    def until(self, there, seconds=8):
        end = time.monotonic() + seconds
        while not there():
            self.assertLess(time.monotonic(), end, self.said)
            time.sleep(0.02)

    def test_a_better_loudspeaker_and_one_that_hangs(self):
        os.environ['SPEAKER_OUT'], best, page = os.path.join(self.dir, 'cards'), ['card A'], self.hub.join()
        bongos.loudspeaker, bongos.LOOK_S, bongos.SILENT_S, bongos.END_S = lambda: best[0], 0.1, 1, 0.3
        states = lambda: [m['state'] for m in map(json.loads, iter(lambda: page.get_nowait() if not page.empty() else None, None)) if 'state' in m]
        threading.Thread(target=bongos.play, args=[self.hub, None, SPEAKER, 0.1], daemon=True).start()
        self.until(lambda: self.hub.player and states())
        self.hub.player('{"to":300,"volume":0.4}')
        self.until(lambda: any(s['seconds'] > 300 for s in states()))
        time.sleep(0.5)
        self.assertEqual(self.said, ['a page has been opened', 'playing on card A'])
        best[0] = 'card B'                                          # it is plugged in
        self.until(lambda: 'playing on card B' in self.said)
        states()                                                    # those from before
        self.until(lambda: any(s['seconds'] > 300 and s['going'] and s['volume'] == 0.4 for s in states()))     # and it goes on where it was
        self.assertTrue(self.said[2].startswith('there is a better loudspeaker'), self.said)
        with open(os.path.join(self.dir, 'cards.pid')) as f:
            os.kill(int(f.read()), signal.SIGSTOP)
        self.until(lambda: self.said.count('playing on card B') == 2)
        self.assertTrue(any(s.startswith('the sound hangs') for s in self.said), self.said)

    def test_it_leaves_nothing_behind(self):
        for name, signals in (('asked', [signal.SIGTERM]), ('twice', [signal.SIGINT, signal.SIGINT, signal.SIGTERM])):
            out = os.path.join(self.dir, name)
            p = subprocess.Popen([sys.executable, os.path.join(HERE, 'fake.py'), '1', '2', '--play', '--port', '0'], stderr=subprocess.PIPE, text=True, env={**os.environ, 'SPEAKER_OUT': out})
            while 'playing on' not in p.stderr.readline():
                pass
            self.until(lambda: os.path.exists(out + '.times') and os.path.getsize(out + '.times'))
            children = subprocess.run(['pgrep', '-P', str(p.pid)], capture_output=True, text=True).stdout.split()
            self.assertEqual(len(children), 2)
            for s in signals:
                p.send_signal(s)
                time.sleep(0.01)
            self.assertEqual(p.wait(5), 0)
            for pid in children:
                with self.assertRaises(ProcessLookupError):
                    os.kill(int(pid), 0)
            self.assertNotRegex(p.stderr.read(), 'the sound|Traceback')         # it was asked to: nothing went wrong
            p.stderr.close()


if __name__ == '__main__':
    unittest.main()
