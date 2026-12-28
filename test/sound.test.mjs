/* What comes out of the engine (piece/sound.js, piece/player.js), sample by sample:  node --test test/sound.test.mjs
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Player } from '../piece/player.js';
import { BLOCK } from '../piece/sound.js';
import { render } from './render.mjs';

const ok = assert.ok, dB = x => 20 * Math.log10(x + 1e-12);
const most = x => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), rms = x => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const sound = ({ L, R }) => { for (const x of [L, R]) ok(x.every(Number.isFinite), 'every sample is a number'); return dB(Math.hypot(rms(L), rms(R))); };
/** How much of a sound is in each octave, round 62.5 Hz to 8 kHz, dB against all of them together. */
function octaves({ L, R, rate }) {
  const N = 16384, power = new Float64Array(N / 2), cut = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  for (let at = 0; at + N <= L.length; at += N) {        // one transform for both: left as the real part, right as the imaginary one
    const a = cut.map((w, i) => w * L[at + i]), b = cut.map((w, i) => w * R[at + i]);
    for (let i = 1, j = 0; i < N; i++) { let k = N >> 1; for (; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { [a[i], a[j]] = [a[j], a[i]]; [b[i], b[j]] = [b[j], b[i]]; } }
    for (let n = 2; n <= N; n *= 2) for (let k = 0; k < n / 2; k++) {
      const c = Math.cos(2 * Math.PI * k / n), s = -Math.sin(2 * Math.PI * k / n);
      for (let i = k; i < N; i += n) { const j = i + n / 2, x = c * a[j] - s * b[j], y = c * b[j] + s * a[j]; a[j] = a[i] - x; b[j] = b[i] - y; a[i] += x; b[i] += y; }
    }
    for (let k = 1; k < N / 2; k++) power[k] += a[k] ** 2 + b[k] ** 2 + a[N - k] ** 2 + b[N - k] ** 2;
  }
  const parts = [62.5, 125, 250, 500, 1000, 2000, 4000, 8000].map(f => { let p = 0; for (let k = Math.ceil(f / Math.SQRT2 * N / rate); k < f * Math.SQRT2 * N / rate; k++) p += power[k]; return p; }), all = parts.reduce((x, y) => x + y);
  return parts.map(p => 10 * Math.log10(p / all));
}
const hits = (seconds, rate, sets) => Array.from({ length: Math.floor(seconds * rate) }, (_, i) => [i / rate, (i * 7 >> 2) % 4, sets[i % sets.length]]);

test('at rest it sounds, on both sides, and never too loud', () => {
  const r = render({ seconds: 24, from: 100 }), level = sound(r); ok(level > -40 && level < -15, `${level.toFixed(1)} dB`);
  for (const x of [r.L, r.R]) ok(rms(x) > 0.3 * Math.max(rms(r.L), rms(r.R)) && most(x) < 0.98);
});

test('played as hard as can be it is louder, and stays below full scale', () => {
  const sets = [0, 1, 2, 3], r = render({ seconds: 16, from: 100, sets, loud: 255, hits: hits(16, 20, sets) }), rest = render({ seconds: 16, from: 100, sets });
  ok(sound(r) > sound(rest) + 6, `${sound(r).toFixed(1)} dB, at rest ${sound(rest).toFixed(1)}`); ok(Math.max(most(r.L), most(r.R)) <= 0.98);
});

test('its colour is the one that was judged by ear', () => {
  const calm = octaves(render({ seconds: 24, from: 100 })), lively = octaves(render({ seconds: 24, from: 400, hits: hits(20, 4, [0]), loud: 110 })), say = x => x.map(v => v.toFixed(1)).join(', ');
  const CALM = [-61.6, -16, -6.1, -2.7, -7.3, -25.1, -26.2, -46.3], LIVELY = [-33.1, -5.8, -3.4, -6.6, -12.6, -21.2, -27.3, -44.2];       // measured on 2026-12-28, when Adrian Freed had said of it "Sounds good"
  ok(CALM.every((x, i) => Math.abs(x - calm[i]) < 1), say(calm)); ok(LIVELY.every((x, i) => Math.abs(x - lively[i]) < 1), say(lively));
});

test('a strike is heard at once, on the side where its drum stands', () => {
  for (const [half, side] of [[1, -1], [3, 1]]) {
    const at = 3.0003, a = render({ seconds: 4, from: 60 }), b = render({ seconds: 4, from: 60, hits: [[at, half]], loud: 120 });
    const first = a.L.findIndex((x, i) => x !== b.L[i] || a.R[i] !== b.R[i]) / 48000 - at; ok(first > 0 && first < 0.007, `${(1000 * first).toFixed(1)} ms after it`);
    const part = Math.round(at * 48000), more = [a.L, a.R].map((x, i) => rms([b.L, b.R][i].slice(part, part + 9600).map((y, j) => y - x[part + j]))); ok(side * (more[1] - more[0]) > 0, `${more}`);
  }
});

test('it stops, is silent, costs nothing then, and goes on where it was', () => {
  const p = new Player(48000), L = new Float32Array(BLOCK), R = new Float32Array(BLOCK), run = s => { let top = 0, last = true; for (let i = 0; i < s * 375; i++) { last = p.render(L, R); top = Math.max(top, most(L), most(R)); } return { top, last }; };
  ok(run(0.5).top === 0, 'nothing before Play'); p.take({ sets: [0], go: true, to: 60 }); ok(run(4).top > 0.02);
  p.take({ go: false }); run(1.25); const { top, last } = run(0.5), at = p.state().seconds; ok(top === 0 && last === false && !p.state().going);
  p.take({ go: true }); ok(run(3).top > 0.02 && p.state().seconds - at > 2 && p.state().seconds - at < 4);
  p.take({ volume: 0 }); run(1); ok(run(0.5).top < 1e-6, 'volume 0'); p.take({ volume: 0.7, to: 899 }); run(3); ok(p.state().seconds < 5, 'over the end of the loop');
  p.take({ sets: [] }); p.take({ hit: [0, 1] }); ok(p.state().front[0] > 0, 'without bongos the first set can be clicked');
});

test('the same playing gives the same sound, and nearly the same at another sample rate', () => {
  const opt = { seconds: 12, from: 200, hits: hits(8, 3, [0]) }, a = render(opt), b = render(opt); assert.deepEqual(a.L, b.L);
  for (const rate of [44100, 96000]) { const c = render({ ...opt, rate }); ok(Math.abs(sound(c) - sound(a)) < 1, `${rate} Hz: ${sound(c).toFixed(1)} dB, ${sound(a).toFixed(1)}`); }
});
