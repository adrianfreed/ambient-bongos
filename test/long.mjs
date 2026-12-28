/* Hours of it, as in an installation, computed one block after the other:  node test/long.mjs [HOURS [FROM]]      FROM: the round to begin with, 0 is the first
   In each round of 15 minutes one to four sets are struck for ten, now and then as hard as can be, and then nobody plays. A line for each round. Wrong would be:
   a sample that is no number or beyond full scale; more memory from round to round; and, at the end of a round, anything that changes slowly being
   elsewhere than in a piece that nobody ever played into. A mouth's first ring is compared only where the voice sings the same note as there: it
   follows the note, and which note of a chord a voice sings depends on the one it came from. How loud the last two minutes are is for reading only: that differs by 2 dB even with nobody
   playing, as the singers' partials meet otherwise each time.
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import { Player } from '../piece/player.js';
import { chance } from '../piece/score.js';
import { BLOCK } from '../piece/sound.js';

const hours = +(process.argv[2] ?? 1), from = +(process.argv[3] ?? 0), rate = 48000, p = new Player(rate), L = new Float32Array(BLOCK), R = new Float32Array(BLOCK), start = performance.now(), dB = x => 20 * Math.log10(x), blocks = Math.round(900 * rate / BLOCK);
const slow = ({ sound: s, score: c }) => [...s.singers.flatMap(x => [x.out, x.sway, x.breath, ...x.rings.flatMap((r, i) => [[r.f, i ? 0 : x.midi], [r.q, i ? 0 : x.midi], r.g])]), s.tilt.f, s.echo.back, s.echo.send, s.echo.loud, s.echo.apart, c.life, c.lean, ...[c.front, c.back, c.quick, c.air, c.breath, c.glow].flat()].map(x => Array.isArray(x) ? x : [x, 0]);      // each with the note that it depends on, if any
const calm = new Player(rate); calm.take({ go: true }); for (let i = 0; i < blocks - 1; i++) calm.render(L, R); const same = slow(calm);
let bad = 0, k = from * blocks, heap, other = 0;
for (let round = from; round < from + hours * 4; round++) {
  let top = 0, sum = 0, n = 0, strikes = 0, away = 0; const sets = Array.from({ length: 1 + round % 4 }, (_, i) => i);
  p.take({ sets, go: true });
  for (let i = 0; i < blocks; i++) {
    const t = i * BLOCK / rate, often = t < 600 ? [0.3, 2, 8, 20][Math.floor(t / 37 + round) % 4] : 0;       // strikes a second
    if (chance(k++, 1) < often * BLOCK / rate) { const set = sets[Math.floor(chance(k, 2) * sets.length)]; p.take({ hit: [set, Math.floor(chance(k, 3) * 4)], mic: [set, 20 + 235 * chance(k, 4) ** 2] }); strikes++; }
    if (i % 3 === 0) for (const set of sets) p.take({ mic: [set, 10] });
    if (i === blocks - 1) away = Math.max(...slow(p).map(([x, note], j) => note === same[j][1] ? Math.abs(x - same[j][0]) / Math.max(1, Math.abs(same[j][0])) : 0)), other = p.sound.singers.filter((x, v) => x.midi !== calm.sound.singers[v].midi).length;
    p.render(L, R);
    for (let j = 0; j < BLOCK; j++) { const x = Math.max(Math.abs(L[j]), Math.abs(R[j])); if (!(x <= 0.98)) bad++; if (x > top) top = x; }
    if (t > 780) { for (let j = 0; j < BLOCK; j++) sum += L[j] ** 2 + R[j] ** 2; n += 2 * BLOCK; }
  }
  globalThis.gc?.(); const { heapUsed, arrayBuffers } = process.memoryUsage(), used = (heapUsed + arrayBuffers) / 1e6; if (round === from + 1) heap = used;
  if (!(away < 1e-3) || used > heap + 10) bad++;
  console.log(`${((round + 1) / 4).toFixed(2)} h: ${sets.length} sets, ${strikes} strikes, highest ${dB(top).toFixed(1)} dBFS, at rest ${dB(Math.sqrt(sum / n)).toFixed(1)} dB, ${away.toExponential(0)} from a piece nobody played into, ${other} of 8 on another note, ${used.toFixed(1)} MB, ${((round + 1 - from) * 900 / ((performance.now() - start) / 1000)).toFixed(0)} s of sound a second${bad ? `, ${bad} WRONG` : ''}`);
}
process.exit(bad ? 1 : 0);
