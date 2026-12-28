#!/usr/bin/env python3
"""bongos.py with made-up bongos in place of an adapter: python3 test/fake.py SETS STRIKES_A_SECOND [bongos.py's own options]
The reports are as recorded (recordings/README.md); who strikes when is made up. With --play the loudspeaker is made up too (speaker.py). Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import math
import os
import random
import sys
import tempfile
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import bongos  # noqa: E402

sets, rate = int(sys.argv[1]), float(sys.argv[2])
del sys.argv[1:3]


def fake(b):
    chance, struck = random.Random(1), {}
    for k in range((sets + 3) // 4):
        b.came(k)
    start = time.monotonic()
    for i in range(1 << 60):
        t = i / 125
        time.sleep(max(0, start + t - time.monotonic()))
        for n in range(4 * ((sets + 3) // 4)):
            r = bytes((n % 4 + 1, 0, 0, 0x80, 0x80, 0x80, 0x80, 0, 0, 8))
            if n < sets:
                if t > 1 and chance.random() < rate / sets / 125:
                    struck[n] = (t, chance.randrange(4), chance.uniform(30, 200))
                at, half, loud = struck.get(n, (-9, 0, 0))
                bits = 1 << bongos.BITS[half] if t - at < 0.06 else 0
                r = bytes((n % 4 + 1, bits & 255, bits >> 8, 0, 255, 255, 0, 0, int(10 + loud * math.exp(-(t - at) / 0.05)) if t > at else 10, 8))
            b.report(n // 4, r)


bongos.read_mac = bongos.read_linux = fake
if '--play' in sys.argv:
    sys.platform = 'linux'
    tools = tempfile.mkdtemp()
    os.environ.setdefault('SPEAKER_OUT', os.path.join(tools, 'sound'))
    os.symlink(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'speaker.py'), os.path.join(tools, 'aplay'))
    os.environ['PATH'] = tools + ':' + os.environ['PATH']
bongos.main()
