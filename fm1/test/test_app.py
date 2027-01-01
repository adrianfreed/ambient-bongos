"""The FM-1 app, but for how the piece sounds (test_piece.mjs): its reader against bongos.py's; the whole app in fm1-base's simulator, with the recordings and with made-up bongos; and base-hid.patch, the
game controllers of felucca-bsp's USB host, against that project's model of the USB hardware. Needs fm1/base (../get-base.sh); builds what it runs. No FM-1
and no adapter come into it. Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE."""
import os
import random
import subprocess
import sys
import unittest

FM1 = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path[:0] = [os.path.join(FM1, '..', 'test'), os.path.join(FM1, '..')]
import bongos  # noqa: E402
from test_reader import EMPTY, OTHERS, bongo, recorded  # noqa: E402

BUILD = os.path.join(FM1, 'build')
APP = os.path.join(FM1, 'app', 'build', 'host', 'bongos_host')
HOLDS = ['', 'bongos', 'something else']                # bongo.h's NOTHING, BONGOS, SOMETHING_ELSE
HALVES = [1 << b for b in bongos.BITS[:4]]
START = 1 << bongos.BITS[4]
ADAPTER = 'usbh plug Controller_Adapter hid 0079:1846'
os.makedirs(BUILD, exist_ok=True)


def made_up(seconds, seed):
    """Four sockets for so long, whatever happens in them: bongos, nothing, other controllers, bytes a little off, buttons at any time."""
    chance, out, holds = random.Random(seed), [], [0] * 4
    for _ in range(int(seconds * 125)):
        for n in range(4):
            if chance.random() < 0.02:
                holds[n] = chance.randrange(5)
            buttons = chance.choice([0, 0, 0, chance.getrandbits(16), chance.choice(HALVES), START])
            r = bongo(n + 1, buttons, chance.randrange(256))
            if holds[n] == 1:
                r = bytes([n + 1, *EMPTY])
            elif holds[n] == 2:
                r = bytes([n + 1, *chance.choice(OTHERS)])
            elif holds[n] == 3:                         # as far off as bongos may be, and one further
                r = bytes([*r[:3], *(min(255, max(0, c + s * chance.choice([0, 15, 16, 16, 16, 17]))) for c, s in zip(r[3:7], (1, -1, -1, 1))), *r[7:]])
            out.append(r)
    return out


class Decoder(unittest.TestCase):
    """app/bongo.h says the same as bongos.py after every single report."""

    @classmethod
    def setUpClass(cls):
        subprocess.run(['cc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-o', f'{BUILD}/decoder', f'{FM1}/test/decoder.c'], check=True)

    def compare(self, reports):
        r = subprocess.run([f'{BUILD}/decoder'], input='\n'.join(x.hex() for x in reports), capture_output=True, text=True, check=True)
        said = [tuple(map(int, line.split())) for line in r.stdout.splitlines()]
        self.assertEqual(len(said), len(reports))
        sockets, strikes, filled, mic = {}, 0, set(), {}
        for i, (x, (holds, down, loud, struck)) in enumerate(zip(reports, said)):
            s = sockets.setdefault(x[0], bongos.Socket())
            fed = s.feed(x)
            hits = fed[1] if fed else []
            if fed:
                mic[x[0]] = fed[2]
            self.assertEqual((HOLDS[holds], [down >> k & 1 for k in range(5)], loud, [k for k in range(4) if struck >> k & 1]),
                             (s.holds, list(s.down), mic.get(x[0], 0), hits), f'report {i}, {x.hex()}')
            strikes += len(hits)
            filled.add(s.holds)
        return strikes, filled

    def test_the_recordings(self):
        self.assertEqual(self.compare([r for _, r in recorded('ordered.txt')])[0], 9)
        self.assertEqual(self.compare([r for _, r in recorded('random.txt')])[0], 86)
        self.assertEqual(self.compare([r for _, r in recorded('rest.txt')])[0], 0)

    def test_anything_else(self):
        for seed in range(4):
            strikes, filled = self.compare(made_up(60, seed))
            self.assertGreater(strikes, 1000)
            self.assertEqual(filled, {'', 'bongos', 'something else'})


class Usb(unittest.TestCase):
    """felucca-bsp's own test of its USB host, which base-hid.patch gives a game controller: with controllers, and without, as it was."""

    def run_with(self, name, *flags):
        subprocess.run(['cc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-variable', '-Wno-missing-field-initializers',
                        '-fsanitize=address,undefined', '-Ichip', '-Itests/stub', *flags, '-o', f'{BUILD}/{name}', 'tests/usb_host_test.c'],
                       cwd=f'{FM1}/base/bsp', check=True)
        r = subprocess.run([f'{BUILD}/{name}'], capture_output=True, text=True)
        self.assertEqual((r.returncode, r.stdout.splitlines()[-1:]), (0, ['USB host: all OK']), r.stdout[-600:] + r.stderr[-900:])
        return r.stdout.count('game controller')

    def test_with_controllers(self):
        self.assertEqual(self.run_with('usb-hid', '-DFELUCCA_USB_HOST_HID=1', '-DFELUCCA_USB_HOST_NAME=1'), 3)

    def test_without(self):
        self.assertEqual(self.run_with('usb-plain'), 0)


class App(unittest.TestCase):
    """The app as it is, in fm1-base's simulator: a script says what is plugged in and what comes from it, and what the app has to have made of it."""

    @classmethod
    def setUpClass(cls):
        r = subprocess.run([sys.executable, f'{FM1}/base/tools/build.py', f'{FM1}/app', '--host'], capture_output=True, text=True)
        if r.returncode:
            raise SystemExit(r.stdout + r.stderr)

    def play(self, lines, checks):
        """Runs a script; `checks` is how many of its lines have to have been checked."""
        name = f'{BUILD}/{self.id().split(".")[-1]}'
        with open(name + '.txt', 'w', encoding='utf-8') as f:
            f.write('\n'.join(lines) + '\n')
        r = subprocess.run([APP, name + '.txt', BUILD], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout[-1500:] + r.stderr[-500:])
        self.assertEqual(r.stdout.count('  ok '), checks, r.stdout[-1500:])

    @staticmethod
    def stream(rows):
        """A recording as the simulator's lines, which take 2 ms each."""
        out, last = [], rows[0][0]
        for t, r in rows:
            if t - last > 0.003:
                out.append(f'wait {round((t - last) * 1000) - 2}')
            last = t
            out.append('usbh report ' + r.hex())
        return out

    UP = ['usb unplug', 'wait 3300', ADAPTER, 'wait 200']

    def test_the_ordered_recording(self):
        want = [f'expect hit1.{h} 1' for h in range(4)] + [f'expect hit2.{h} {1 + (h == 3)}' for h in range(4)]
        self.play(self.UP + self.stream(recorded('ordered.txt')) + want + ['expect sets 2', 'expect usbh_held 0'], 10)

    def test_the_free_playing(self):
        hits, sockets = {}, {}
        for _, r in recorded('random.txt'):
            for h in (sockets.setdefault(r[0], bongos.Socket()).feed(r) or (0, []))[1]:
                hits[r[0], h] = hits.get((r[0], h), 0) + 1
        self.assertEqual(sum(hits.values()), 86)
        self.play(self.UP + self.stream(recorded('random.txt')) + [f'expect hit{n}.{h} {k}' for (n, h), k in hits.items()] + ['expect usbh_held 0'], len(hits) + 1)

    def round_of(self, held, ms=8):
        """All four sockets once or more, 8 ms a round: {socket: its buttons}; the sockets not named are empty."""
        return ['usbh report ' + (bongo(n, held[n]) if n in held else bytes([n, *EMPTY])).hex() for n in (2, 3, 4, 1)] * (ms // 8)

    @staticmethod
    def white():
        with open(f'{FM1}/base/include/plat.h', encoding='utf-8') as f:
            white = next(line for line in f if line.startswith('#define PLAT_WHITE_KEYS'))
        return [int(k) for k in white[white.index('{') + 1:white.index('}')].split(',')]

    def test_each_half_and_its_key(self):
        keys = self.white()
        self.assertEqual(len(set(keys)), 16)
        lines, checks = self.UP + self.round_of({n: 0 for n in range(1, 5)}, 80) + ['expect sets 4', 'expect lit 0'], 2
        for n in range(1, 5):
            for h, bit in enumerate(HALVES):
                rest = {k: 0 for k in range(1, 5)}
                lines += self.round_of({**rest, n: bit}, 24) + [f'expect hit{n}.{h} 1', f'expect down{n} {1 << h}', f'expect lit {1 << keys[4 * (n - 1) + h]}']
                lines += self.round_of(rest, 160) + ['expect lit 0', f'expect hit{n}.{h} 1']
                checks += 5
        self.play(lines + ['expect rate 500'], checks + 1)

    def test_sets_that_come_and_go(self):
        lines = self.UP + self.round_of({3: HALVES[0]}, 80) + ['expect sets 1', 'expect holds3 1', 'expect hit3.0 0']       # held down when they come: no strike
        lines += self.round_of({3: 0}, 80) + self.round_of({3: HALVES[0]}, 80) + ['expect hit3.0 1']
        lines += self.round_of({}, 80) + ['expect sets 0'] + self.round_of({3: 0}, 80) + ['expect sets 1', 'expect hit3.0 0']   # put in again: from 0
        lines += self.round_of({3: HALVES[1]}, 80) + ['expect hit3.1 1', 'usbh unplug', 'wait 100', 'expect sets 0', 'expect usbh 1']
        lines += [ADAPTER, 'wait 200', 'expect sets 0'] + self.round_of({3: 0}, 80) + ['expect sets 1', 'expect hit3.1 0']
        self.play(lines, 13)

    def test_computer_or_bongos(self):
        sel = 'tap SEL'
        self.play(['wait 5000', 'expect host 0', 'supply 2', 'usb unplug', 'wait 5000', 'expect host 0',      # its 5 V are still there: it sleeps
                   'supply 0', 'wait 2500', 'expect host 0', 'wait 1000', 'expect host 1',                     # the cable is out
                   sel, 'wait 5000', 'expect host 0', sel, 'wait 100', 'expect host 1',                        # chosen: stays so
                   'usb plug', sel, 'wait 200', 'expect host 0', 'usb unplug', 'wait 9000', 'expect host 0'], 8)

    def test_midi_is_taken_away(self):
        """Nobody wants it here, but unread it keeps out what the installer sends."""
        self.play(['midi 90 3C 40'] * 50 + ['expect midi_in_usb 50'], 1)

    def test_how_busy(self):
        """load.py's question, and no other, is answered: among the rest, 48 notes may ring, and the render has never taken too long."""
        self.play(['wait 500', 'midi BF 76 00', 'midi BE 77 00', 'expect_no_out USB BF 71 30', 'midi BF 77 00', 'expect_out USB BF 71 30', 'expect_out USB BF 74 00'], 3)

    def test_other_devices(self):
        self.play(['usb unplug', 'wait 3300', 'usbh plug Some_Pad hid 045e:028e', 'wait 200', 'expect usbh 2', *self.round_of({1: 0}, 80), 'expect sets 0', 'usbh unplug',
                   'wait 100', 'usbh plug Some_Keys', 'wait 200', 'expect sets 0', 'usbh unplug', 'wait 100', ADAPTER, 'wait 200', 'usbh report 0102',
                   'usbh report 00' + bongo(1).hex()[2:], 'usbh report 05' + bongo(1).hex()[2:], 'usbh report ' + bongo(1).hex() + '00', *self.round_of({1: 0}, 80), 'expect sets 1'], 4)

    def test_the_piece_by_itself(self):
        """It begins at power-on; PLAY stops and starts it; SELECT goes through its 15 minutes, past both ends."""
        self.play(['wait 2000', 'expect going 1', 'expect heard 1', 'expect chord 0', 'expect seconds 2', 'expect runs 0', 'tap PLAY', 'wait 1500', 'expect going 0', 'expect heard 0',
                   'tap PLAY', 'wait 1000', 'expect going 1', 'expect heard 1', 'turn SELECT 4', 'wait 200', 'expect seconds 63', 'turn SELECT -5', 'wait 100', 'expect seconds 888',
                   'turn SELECT 1', 'wait 200', 'expect seconds 3'], 12)

    def test_strikes_reach_the_piece(self):
        """Left pulls to B minor, right to D major; each set has voices of its own."""
        rest, lines = {2: 0, 4: 0}, [*self.UP, 'wait 1000']
        lines += self.round_of(rest, 80) + ['expect runs 0', 'expect pull 40']
        lines += (self.round_of({2: HALVES[0], 4: 0}, 24) + self.round_of(rest, 160)) * 4 + ['expect runs 1', 'expect pull -29']     # 40 - 140 (1 - 0.84 ** 4), and a little of it has faded
        right = self.round_of({2: 0, 4: HALVES[3]}, 24) + self.round_of(rest, 160)
        self.play(lines + right * 2 + ['expect runs 2'] + right * 8 + ['expect pull 100'], 6)

    def test_keys_that_play(self):
        """The first four without any bongos; with some, those that are theirs; and their lights."""
        white = self.white()
        lines = ['wait 500']
        for h in range(4):
            lines += [f'key {white[h]} down', 'wait 30', f'expect lit {1 << white[h]}', f'key {white[h]} up', 'wait 100', 'expect lit 0']
        lines += ['expect runs 2', f'key {white[9]} down', 'wait 30', 'expect lit 0', f'key {white[9]} up', 'wait 30', 'expect runs 2']
        lines += self.UP + self.round_of({3: 0}, 80) + ['expect pull 51', f'key {white[0]} down', 'wait 30', f'key {white[0]} up', 'wait 30', 'expect pull 51',   # the last two were on the right
                                                        f'key {white[8]} down', 'wait 30', f'expect lit {1 << white[8]}', f'key {white[8]} up', 'wait 30', 'expect pull 27']
        self.play(lines, 15)

    def test_too_busy(self):
        """When the render takes too long, 4 notes fewer than ring, and no fewer again until those are gone; never fewer than 16; and one more each second."""
        one = [self.round_of({2: HALVES[i % 4]}, 24) + self.round_of({2: 0}, 72) for i in range(4)]
        lines = [*self.UP, *(x for i in range(70) for x in one[i % 4]), 'expect limit 48', 'expect live 46', 'expect after_overload 42', 'expect after_overload 42', 'wait 60', 'expect limit 42']
        self.play(lines + ['wait 3000', 'expect limit 45', 'wait 9000'] + ['expect after_overload 16', 'wait 60'] * 3, 9)


if __name__ == '__main__':
    unittest.main()
