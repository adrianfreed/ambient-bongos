#!/usr/bin/env python3
"""How busy the FM-1 is with the piece: asks it once a second over USB.   python3 fm1/load.py [seconds]
Needs mido and python-rtmidi. Copyright (c) 2026 Adrian Freed. MIT licence, see ../LICENSE."""
import sys
import time

import mido

WHAT = ['load %', 'at most %', 'notes', 'may ring', 'second core', 'reports/s', 'too busy']


def main(seconds=10.0):
    name = next((n for n in mido.get_output_names() if 'fm1' in n.lower() or 'fm-1' in n.lower()), None)
    if not name:
        sys.exit('no FM-1 on USB')
    print(' | '.join(WHAT))
    with mido.open_output(name) as out, mido.open_input(name) as come:
        start = time.monotonic()
        for k in range(int(seconds) + 1):
            wait = start + k
            while time.monotonic() < wait:
                time.sleep(0.005)
            list(come.iter_pending())
            out.send(mido.Message('control_change', channel=15, control=119, value=0))
            time.sleep(0.15)
            got = {m.control - 110: m.value for m in come.iter_pending() if m.type == 'control_change' and m.channel == 15 and 110 <= m.control <= 116}
            if len(got) < 7:
                print('no answer')
                continue
            got[5] *= 4
            print(' | '.join(f'{got[i]:>{len(w)}}' for i, w in enumerate(WHAT)), flush=True)


if __name__ == '__main__':
    main(*map(float, sys.argv[1:]))
