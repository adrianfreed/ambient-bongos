#!/usr/bin/env python3
"""Do the FM-1's checks notice when something is broken? For each line below a copy with that one thing changed, on which test_app.py has to fail, or for the
piece (Piece: and which of its tests) test_piece.mjs; and one with nothing changed, on which they must not.  python3 fm1/test/broken.py   The copies stay in the
computer's folder for temporary files. Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE."""
import concurrent.futures
import os
import shutil
import subprocess
import sys
import tempfile

FM1 = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
HOST, DESC, READER, APP = 'base/bsp/chip/usb_host.c', 'base/bsp/chip/usb_host_desc.h', 'app/bongo.h', 'app/app.c'
SCORE, SOUND, PLAYER = 'app/score.c', 'app/sound.c', 'app/player.c'
BREAKS = [
    # the tests, what is broken, file, from, to
    ('Decoder', 'halves in another order', READER, '{3, 2, 0, 1, 9}', '{2, 3, 0, 1, 9}'),
    ('Decoder', 'four reports are enough', READER, '#define STEADY 5u ', '#define STEADY 4u '),
    ('Decoder', 'one further off is still a bongo', READER, '#define NEAR 16 ', '#define NEAR 17 '),
    ('Decoder', 'held down when they come is a strike', READER, '            s->down = (uint8_t)down;                    /* what', '            /* what'),
    ('App', 'the fourth socket is not read', APP, 'r[0] > SOCKETS', 'r[0] >= SOCKETS'),
    ('App', 'a set put in again goes on counting', APP, '        memset(b->hits, 0, sizeof b->hits);\n', ''),
    ('App', 'a computer that sleeps is left', APP, 'plat_battery_charging() <= 0', '1'),
    ('App', 'what SEL chose does not last', APP, '        ui.chosen = 1;\n', ''),
    ('App', 'any controller is the adapter', APP, ' || (id && id != ADAPTER)', ''),
    ('App', 'unplugged, the bongos stay', APP, '        ui.refused = 0;\n        forget();', '        ui.refused = 0;'),
    ('App', 'keys of another set light up', APP, '= &set[k / HALVES];', '= &set[k % SOCKETS];'),
    ('App', 'what comes over MIDI stays in the queue', APP, '    while (plat_midi_in(&midi, 0))                      /*', '    midi = 0; if (0) /*'),
    ('App', 'strikes do not reach the piece', APP, '            piece_take(TAKE_HIT, r[0] - 1u, h);\n', ''),
    ('App', 'nor which sets are there', APP, 'if (in != ui.lined_up && piece_take(TAKE_SETS, in, 0))', 'if (in != ui.lined_up)'),
    ('App', 'keys of sets that are not there play', SCORE, '    return -1;\n}\nfloat score_place', '    return 0;\n}\nfloat score_place'),
    ('App', 'it waits for PLAY', APP, '    piece_take(TAKE_GO, 1, 0);                          /* by', '    /* by'),
    ('App', 'SELECT stops at the beginning', APP, '% 900 + 900) % 900', '% 900)'),
    ('App', 'once too busy it stays thin', APP, '            sound.limit++;', '            {}'),
    ('App', 'down to no notes at all', APP, 'now > least + DOWN ? now - DOWN : least', 'now > DOWN ? now - DOWN : 0'),
    ('App', 'one overload after another takes more notes while the last still fade', APP, '    if (out.going)\n        return;\n', ''),
    ('App', 'notes go that do not ring', APP, 'now = sound.limit < sound.live ? sound.limit : sound.live;', 'now = sound.limit;'),
    ('Piece: no number', 'no number stays in what rounding left', SOUND, 'return x > -1.0f && x < 1.0f ? x : 0.0f;', 'return x;'),
    ('Piece: no number', 'no number stays in a voice', PLAYER, '    if (bad) {', '    if (0 && bad) {'),
    ('Piece: notes', 'left and right pull the same way', SCORE, '((right ? 1.0f : -1.0f) - score.lean)', '(1.0f - score.lean)'),
    ('Piece: notes', 'a tie goes the other way', SCORE, 't == 1056 ? 0.4999f : 0.5001f', '0.5001f'),
    ('Piece: notes', 'a louder strike gives no more', SCORE, '            give(&in.drums[h->drum], h->front, HEARD * (x - h->most));\n', ''),
    ('Piece: notes', 'a chord forgets its third', SCORE, '(has >> in.third & 1u ? 0 : 200)', '0'),
    ('Piece: waveform', 'the echoes do not glide', SOUND, '        part += step;\n', '        part += 0.0f * step;\n'),
    ('Piece: waveform', 'one delay of the hall is one sample longer', SOUND, '1482, 1655, 1837, 2024, 2215, 2419,', '1482, 1655, 1837, 2024, 2216, 2419,'),
    ('Piece: waveform', 'what rounding leaves is lost, and more', SOUND, '#define HALL_IS 8192.0f ', '#define HALL_IS 128.0f '),
    ('Piece: breath', 'the breath is 1 dB louder', SOUND, '#define BREATH 0.501187234f', '#define BREATH 0.562341325f'),
    ('Piece: lower limit', 'more notes than there may be', SOUND, 'staying > sound.limit; staying--', 'staying > 255u; staying--'),
    ('Piece: waveform', 'the second core\'s notes are lost', SOUND, '    notes_of(1, 0, n);\n', '    notes_of(1, n, n);\n'),
    ('Piece: comes in', 'an echo longer than its line', SOUND, 'if (a < 0) a += ECHO;', ''),
    ('Usb', 'set up once, and never again when that was lost', HOST, 'if (!uh.again && !(sie_rd(S_DEVCTL) & 1u)) {', 'if (0) {'),
    ('Usb', 'set up again for the first device only', HOST, 'uh.tried = uh.again = 0;\n            uh.hub_addr', 'uh.tried = 0;\n            uh.hub_addr'),
    ('Usb', 'and not for one plugged in again at once', HOST, 'uh.fault = uh.again = 0;', 'uh.fault = 0;'),
    ('Usb', 'set up again and again', HOST, '        uh.again = 1;\n', ''),
    ('Usb', 'a controller started again still has its computer', 'base/bsp/chip/usb.c', '    usb.config = 0;                                     /* (a controller that', '    /* (a controller that'),
    ('Usb', 'a report is read from one byte too early', HOST, 'uh_hid_r = r + 1u + n;', 'uh_hid_r = r + n;'),
    ('Usb', 'the ring takes one byte too many', HOST, '- (w - uh_hid_r) < n + 1u)', '- (w - uh_hid_r) < n)'),
    ('Usb', 'reports of a device that is gone', HOST, 'r == uh_hid_w || !usb_host_dev_up(0)', 'r == uh_hid_w'),
    ('Usb', 'the next device begins with the last one\'s reports', HOST, 'uh_hid_r = uh_hid_w; ', ''),
    ('Usb', 'beside a MIDI device it is not found', HOST, 'FELUCCA_USB_HOST_HID ? UH_DEV_HID : UH_DEV_MIDI', 'UH_DEV_MIDI'),
    ('Usb', 'it is polled as if it were a bulk endpoint', DESC, '                m->in_type = 3u;\n', '                m->in_type = 2u;\n'),
    ('Usb', 'an alternate setting that nobody selects', DESC, 'd[i + 5] == 3u && d[i + 3] == 0u;', 'd[i + 5] == 3u;'),
]


ONLY = sys.argv[1:]                                     # only those with one of these in what they are called


def run(tests, what='', file='', old='', new=''):
    """'' when the tests noticed it, or passed where nothing was changed."""
    top = os.path.realpath(tempfile.mkdtemp(prefix='broken-fm1-'))
    to = os.path.join(top, 'fm1')
    for name in ('bongos.py', 'test', 'recordings', 'piece'):
        os.symlink(os.path.join(FM1, '..', name), os.path.join(top, name))
    skip = shutil.ignore_patterns('build', '__pycache__', '.git')
    for name in ('app', 'test'):
        shutil.copytree(os.path.join(FM1, name), os.path.join(to, name), ignore=skip)
    if file.startswith('base/'):                        # the USB host alone: its test needs nothing else of the base
        for name in ('chip', 'tests'):
            shutil.copytree(os.path.join(FM1, 'base', 'bsp', name), os.path.join(to, 'base', 'bsp', name), ignore=skip)
    else:
        os.symlink(os.path.join(FM1, 'base'), os.path.join(to, 'base'))
    if file:
        with open(os.path.join(to, file), encoding='utf-8') as f:
            text = f.read()
        if text.count(old) != 1:
            return what + ': NOT BROKEN, its text is not there once'
        with open(os.path.join(to, file), 'w', encoding='utf-8') as f:
            f.write(text.replace(old, new))
    piece = ['node', '--test', *(['--test-name-pattern', tests[7:]] if tests.startswith('Piece: ') else []), os.path.join(to, 'test', 'test_piece.mjs')]
    runs = [piece] if tests.startswith('Piece') else [[sys.executable, os.path.join(to, 'test', 'test_app.py'), *tests.split()], *([piece] if not file else [])]
    done = [subprocess.run(r, capture_output=True, text=True) for r in runs]
    said, failed = ''.join(r.stdout + r.stderr for r in done), any(r.returncode for r in done)
    with open(os.path.join(top, 'said.txt'), 'w', encoding='utf-8') as f:
        f.write(said)
    noticed = 'AssertionError' in said or 'ERROR: AddressSanitizer' in said or 'runtime error' in said   # a test that failed, not a copy that did not build
    if file:
        return '' if failed and noticed else f'{what}: NOT NOTICED ({top}/said.txt)'
    return '' if not failed else f'IT FAILS AS IT IS ({top}/said.txt)'


with concurrent.futures.ThreadPoolExecutor(4) as pool:
    results = list(pool.map(lambda b: run(*b), [('Decoder Usb App',), *(b for b in BREAKS if not ONLY or any(o in b[1] for o in ONLY))]))
print(''.join(r + '\n' for r in results if r) + '%d of %d as they should be' % (results.count(''), len(results)))
sys.exit(any(results))
