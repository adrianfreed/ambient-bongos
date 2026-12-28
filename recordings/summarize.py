#!/usr/bin/env python3
"""Every figure README.md quotes from the recordings beside it: the presses in order, the sound level at rest and round each press, the
loudest seconds with no button down, and what one set hears while the other is struck.
    python3 recordings/summarize.py > recordings/summary.txt
Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE."""
import collections, os, re
HERE = os.path.dirname(os.path.abspath(__file__))
LINE = re.compile(r'\s*([\d.]+) ms\s+socket (\d)\s+(?:first)?\s*((?:[0-9a-f]{2} ?){10})$')

def rows(name):                    # socket -> [(s, the ten bytes)], one for each change; and the counts at the recording's end
    r, end = {}, []
    for l in open(os.path.join(HERE, name), encoding='utf-8'):
        m = LINE.match(l)
        if m: r.setdefault(int(m[2]), []).append((float(m[1]) / 1000, [int(x, 16) for x in m[3].split()]))
        elif end or l.startswith('---'): end.append(l.rstrip())
    return r, end

def reports(r, until):             # the changes as one value for each report, 8 ms apart
    out, i, t = [], 0, r[0][0]
    while t < until:
        while i + 1 < len(r) and r[i + 1][0] <= t + 0.004: i += 1
        out.append((t, r[i][1])); t += 0.008
    return out
def struck(b): return b[1] & 15    # one of the four drum halves is down

def levels(r, until):              # byte 8 round the presses of a drum half, on the set itself and on the other one
    f = {s: reports(r[s], until) for s in (1, 2)}; down = {s: [t for t, b in f[s] if struck(b)] for s in f}
    near = lambda t, s, by: any(abs(t - d) < by for d in down[s])
    for a, o in ((1, 2), (2, 1)):
        own = max(b[8] for t, b in f[a] if near(t, a, 0.05))
        his = sorted(b[8] for t, b in f[o] if b[3:7] != [0x80] * 4 and near(t, a, 0.05) and not near(t, o, 0.5))
        print(f"while socket {a} was struck its own byte 8 reached {own}, socket {o}'s {his[-1]}, 99% of the {len(his)} reports {his[int(len(his) * 0.99)]} or under")
    press = {s: [i for i in range(1, len(f[s])) if struck(f[s][i][1]) & ~struck(f[s][i - 1][1])] for s in f}
    top = sorted(max(b[8] for _, b in f[s][max(0, i - 12):i + 8]) for s in f for i in press[s])
    print(f'the most from 96 ms before to 56 ms after each press of a drum half: from {top[0]} to {top[-1]}, median {top[len(top) // 2]}, {len(top)} presses')
    when = collections.Counter()   # the same most, of a press by itself, no other within 160 ms, that was heard: above 14
    for s in f:
        for i in press[s]:
            w = [b[8] for _, b in f[s][max(0, i - 12):i + 8]]
            if i >= 12 and max(w) > 14 and sum(abs(i - j) <= 20 for j in press[s]) == 1: when[(w.index(max(w)) - 12) * 8] += 1
    print(f"when that was, for the {sum(when.values())} presses by themselves that were heard: " + ', '.join(f'{t} ms {n}x' for t, n in sorted(when.items())))

for name in ('rest.txt', 'random.txt', 'ordered.txt'):
    r, end = rows(name)
    print(f'== {name}: ' + '; '.join(re.sub(r', \d+ changes', '', l) for l in end if l.startswith('socket')))
    lo, hi = ([l.split() for l in end if l.split()[0] == w] for w in ('lo', 'hi'))
    if name != 'rest.txt': levels(r, {'random.txt': 180, 'ordered.txt': 90}[name])
    for k, s in enumerate(sorted(r)):
        inn = next((t for t, b in r[s] if b[3:7] != [0x80] * 4), None)
        if inn is None: continue
        level = [b[8] for _, b in r[s] if b[3:7] != [0x80] * 4]     # with bongos in; from the start, then the extremes at its end too,
        if inn == r[s][0][0]: level += [int(x[k][9], 16) for x in (lo, hi)]     # since rest.txt has no line for each change
        print(f'socket {s}: bongos in it from {inn:.1f} s, byte 8 then from {min(level)} to {max(level)}')
        was, down, presses = 0, {}, []
        for t, b in r[s]:
            w = b[1] | b[2] << 8
            for i in range(16):
                if w >> i & 1 and not was >> i & 1: down[i] = [t, i + 1, None]; presses.append(down[i])
                if was >> i & 1 and not w >> i & 1 and i in down: down[i][2] = t - down[i][0]
            was = w
        if name == 'ordered.txt':
            print('  presses: ' + ', '.join(f'button {i} at {t:.2f} s' + (f' for {h * 1000:.0f} ms' if h else ', never let go') for t, i, h in presses))
        elif presses: print(f'  {len(presses)} presses from {presses[0][0]:.1f} s to {presses[-1][0]:.1f} s')
        # a level lasts until the next change; a second counts as quiet of buttons if none was down at any time in it
        sec = {}
        for (t, b), (t2, _) in zip(r[s], r[s][1:] + [(r[s][-1][0], None)]):
            for q in range(int(t), int(t2) + 1): p, w = sec.get(q, (0, 0)); sec[q] = (max(p, b[8]), w | b[1] | b[2] << 8)
        free = {q: p for q, (p, w) in sec.items() if not w and q > inn}
        if free: q = max(free, key=free.get); print(f'  loudest second with no button down: {free[q]} at {q} s; {sum(p <= 12 for p in free.values())} of the {len(free)} such seconds stayed at 12 or under')
