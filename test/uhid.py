#!/usr/bin/env python3
"""A made-up adapter for a real Linux: python3 test/uhid.py SETS SECONDS [STRIKES_A_SECOND]
The kernel (uhid) takes it for one that is plugged in by USB and makes a /dev/hidraw for it, which bongos.py then finds and reads. It needs the right to write
/dev/uhid (as root: modprobe uhid). Its reports are as recorded (recordings/README.md); who strikes when is made up.
Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import os
import random
import struct
import sys
import time

# What it says it sends: four reports, 1-4, each with 16 buttons, six axes of a byte and a direction pad in the last byte. WRITTEN AFTER the recorded
# reports, not the adapter's own words.
WORDS = bytes.fromhex('05 01 09 04 a1 01'.replace(' ', ''))
for k in range(1, 5):
    WORDS += bytes.fromhex(('a1 02 85 %02x 05 09 19 01 29 10 15 00 25 01 75 01 95 10 81 02 05 01 09 30 09 31 09 32 09 35 09 33 09 34 15 00 26 ff 00 75 08 95 06 81 02'
                            ' 09 39 15 00 25 07 75 04 95 01 81 42 75 04 95 01 81 03 c0' % k).replace(' ', ''))
WORDS += b'\xc0'
CREATE2, DESTROY, INPUT2, BUS_USB = 11, 1, 12, 3            # linux/uhid.h, linux/input.h

sets, seconds, rate = int(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]) if len(sys.argv) > 3 else 2
dev = os.open('/dev/uhid', os.O_RDWR | os.O_NONBLOCK)
os.write(dev, struct.pack('<I128s64s64sHHIIII4096s', CREATE2, b'made-up Controller Adapter', b'', b'', len(WORDS), BUS_USB, 0x0079, 0x1846, 0, 0, WORDS))
start, chance, struck = time.monotonic(), random.Random(2), {}
for i in range(int(seconds * 125)):
    time.sleep(max(0, start + i / 125 - time.monotonic()))
    try:
        while os.read(dev, 5000):
            pass                                            # what the kernel says: started, opened, closed
    except BlockingIOError:
        pass
    for n in range(4):
        r = bytes((n + 1, 0, 0, 0x80, 0x80, 0x80, 0x80, 0, 0, 8))
        if n < sets:
            if i > 125 and chance.random() < rate / sets / 125:
                struck[n] = (i, 1 << chance.choice((3, 2, 0, 1)))
            at, bit = struck.get(n, (-99, 0))
            r = bytes((n + 1, bit if i - at < 8 else 0, 0, 0, 0xff, 0xff, 0, 0, 90 if i - at < 6 else 10, 8))
        os.write(dev, struct.pack('<IH', INPUT2, len(r)) + r)
os.write(dev, struct.pack('<I', DESTROY))
