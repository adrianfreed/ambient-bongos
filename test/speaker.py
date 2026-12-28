#!/usr/bin/env python3
"""A stand-in for aplay, to test bongos.py --play without a sound card: it takes raw sound from stdin as fast as a card would play it, behind a buffer of the
size asked for, and says "underrun" when nothing is there in time. $SPEAKER_OUT: a file for the sound; beside it, .times: when it began to play (time.monotonic)
at which frame, a line for each start; .late: by how much this computer has woken it too late, at most, in s; and .pid. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import os
import sys
import time

opt = dict(a.split('=') for a in sys.argv if a.startswith('--'))
rate = int(sys.argv[sys.argv.index('-r') + 1])
size, period = (int(int(opt[k]) * rate / 1e6) for k in ('--buffer-time', '--period-time'))
out = open(os.environ['SPEAKER_OUT'], 'wb')
times = open(os.environ['SPEAKER_OUT'] + '.times', 'w')
with open(os.environ['SPEAKER_OUT'] + '.pid', 'w') as f:
    print(os.getpid(), file=f)
written, start, late = 0, None, 0                       # frames; when frame 0 would have been played; s
while True:
    chunk = b''
    while len(chunk) < 4 * period:
        more = os.read(0, 4 * period - len(chunk))
        if not more:
            sys.exit(0)
        chunk += more
    if start is not None:
        until = start + (written + period - size) / rate
        wait = until - time.monotonic()
        if wait > 0:
            time.sleep(wait)
            if time.monotonic() - until > late:
                late = time.monotonic() - until
                with open(os.environ['SPEAKER_OUT'] + '.late', 'w') as f:
                    print(late, file=f)
        if (time.monotonic() - start) * rate > written:
            print('underrun!!!', file=sys.stderr, flush=True)
            start = None
    written += period
    out.write(chunk)
    out.flush()
    if start is None and written >= size:               # like aplay it begins when the buffer is full
        start = time.monotonic() - (written - size) / rate
        print(start, file=times, flush=True)
