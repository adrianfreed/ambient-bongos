/* The piece as the FM-1 has it against ../../piece, from the same strikes: every note, and how it sounds.   node fm1/test/test_piece.mjs [part of a test's name]
   Needs fm1/base (../get-base.sh). Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { RATE, build, events, fm1, off, original } from './both.mjs';

const every = (from, to, step, hit) => Array.from({ length: Math.round((to - from) / step) }, (_, i) => [from + i * step, ...hit(i)]), one = i => [(i * 7 >> 2) % 4], all = i => [i % 4, (i >> 2) % 4];
const all_notes = build(96), its_notes = build(48);

/** Notes and chords alike: which, whose, when (within 0.1 ms: 32 bits add up to 1 sample in 11 minutes) and how. */
function same(a, b) {
  assert.equal(b.length, a.length);
  for (const [i, x] of a.entries()) {
    const y = b[i], what = `${i}: ${JSON.stringify(x)} is ${JSON.stringify(y)}`;
    for (const k of ['kind', 'v', 'midi', 'chord']) assert.equal(y[k], x[k], what);
    assert.deepEqual(y.parts, x.parts, what); assert.ok(Math.abs(y.at - x.at) < 4, what);
    for (const k of ['vel', 'long', 'place']) if (k in x) assert.ok(Math.abs(y[k] - x[k]) < 0.002, what);
  }
}
/** dB in each of some bands, left and right. */
function bands({ L, R }) {
  const N = 8192, edges = [20, 60, 120, 250, 500, 1000, 2000, 4000, 8000, 16000], out = [];
  for (const x of [L, R]) {
    const sum = new Float64Array(edges.length - 1);
    for (let o = 0; o + N <= x.length; o += N) {
      const re = Float64Array.from({ length: N }, (_, i) => x[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N))), im = new Float64Array(N);
      for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
      for (let l = 2; l <= N; l *= 2) for (let k = 0; k < l / 2; k++) {
        const c = Math.cos(-2 * Math.PI * k / l), s = Math.sin(-2 * Math.PI * k / l);
        for (let p = k; p < N; p += l) { const q = p + l / 2, u = re[q] * c - im[q] * s, v = re[q] * s + im[q] * c; re[q] = re[p] - u; im[q] = im[p] - v; re[p] += u; im[p] += v; }
      }
      for (let k = 1; k < N / 2; k++) { const b = edges.findIndex(e => k * RATE / N < e) - 1; if (b >= 0) sum[b] += re[k] ** 2 + im[k] ** 2; }
    }
    out.push(...Array.from(sum, x => 10 * Math.log10(x)));
  }
  return out;
}

test('the notes of all 15 minutes, untouched and with one to four sets that come and go', () => {
  const scenes = { untouched: [901, 0, {}], one: [300, 560, { hits: every(1, 290, 0.43, one), loud: 90 }],
    some: [300, 130, { sets: [1, 3], hits: every(1, 290, 0.21, i => [(i * 5 >> 2) % 4, i % 3 ? 1 : 3]), loud: 50, more: [[80 * RATE, 1, 15, 0], [150 * RATE, 1, 0, 0], [170 * RATE, 1, 6, 0], [200 * RATE, 4, 0, 880], [230 * RATE, 0, 0, 0], [240 * RATE, 0, 1, 0]] }],
    four: [200, 700, { sets: [0, 1, 2, 3], hits: every(1, 190, 0.0625, all), loud: 120 }] };
  for (const [name, [s, from, e]] of Object.entries(scenes)) {
    const what = events(e), a = original(s, from, what, false), b = fm1(its_notes, s, from, what, 0);
    same(a.notes, b.notes); assert.ok(a.notes.length > { untouched: 200, one: 1000, some: 1000, four: 3000 }[name], `${name}: ${a.notes.length}`);
  }
});
test('the same waveform, but for the breath, whose noise is another one', () => {
  for (const [from, e, most] of [[0, {}, -46], [200, { hits: every(1, 19, 0.25, one) }, -40], [700, { sets: [0, 1, 2, 3], hits: every(1, 19, 0.0625, all) }, -40]]) {
    const what = events(e).filter(x => x[1] !== 2), is = off(original(20, from, what), fm1(all_notes, 20, from, what));
    assert.ok(is < most, `from ${from}: ${is.toFixed(1)} dB`);
  }
});
test('with the breath each band is as loud', () => {
  const what = events({ sets: [0, 1, 2, 3], hits: every(1, 24, 0.25, all), loud: 120 }), a = bands(original(25, 700, what)), b = bands(fm1(all_notes, 25, 700, what));
  for (const [i, x] of a.entries()) assert.ok(Math.abs(b[i] - x) < 0.25, `band ${i}: ${(b[i] - x).toFixed(2)} dB`);
});
test('no more than 48 notes at once, never too loud, and one core or two alike', () => {
  const what = events({ sets: [0, 1, 2, 3], hits: every(0.5, 19, 1 / 40, all), loud: 255 }), a = fm1(its_notes, 20, 420, what), b = fm1(its_notes, 20, 420, what, 1);
  assert.equal(a.most, 48); assert.equal(off(a, b), -Infinity);
  assert.ok(a.L.every(x => Math.abs(x) <= 0.98) && a.R.every(x => Math.abs(x) <= 0.98));
});
test('a lower limit holds within 0.1 s, without a click, and the notes go on', () => {
  const what = events({ sets: [0, 1, 2, 3], hits: every(0.5, 9, 1 / 16, all) }), a = fm1(its_notes, 10, 420, what, 2), b = fm1(its_notes, 10, 420, what, 2, 20), jump = ({ L }) => { let most = 0; for (let i = 5 * RATE; i < L.length; i++) most = Math.max(most, Math.abs(L[i] - 2 * L[i - 1] + L[i - 2])); return most; };
  assert.ok(a.later > 40, `${a.later}`); assert.ok(b.later >= 20 && b.later <= 28, `${b.later}: those that are fading count as well`); same(a.notes, b.notes);
  assert.ok(jump(b) < 1.5 * jump(a), `${jump(b)} ${jump(a)}`);
});
test('what is no number any more goes away at once, and the piece goes on', () => {
  const what = events({ hits: every(0.5, 11, 1 / 3, one) }), a = fm1(its_notes, 12, 420, what, 2), b = fm1(its_notes, 12, 420, what, 2, 'voice'), c = fm1(its_notes, 12, 420, what, 2, 'rest'), rms = ({ L }) => Math.sqrt(L.subarray(9 * RATE).reduce((e, x) => e + x * x, 0) / (3 * RATE));
  same(a.notes.filter(x => x.kind !== 'choir'), b.notes.filter(x => x.kind !== 'choir')); assert.ok(b.L.every(x => Math.abs(x) < 1) && b.R.every(x => Math.abs(x) < 1));
  const is = off(a, c); assert.ok(is > -200 && is < -25, `${is}`);
  assert.ok(Math.abs(20 * Math.log10(rms(b) / rms(a))) < 2, `${rms(a)} ${rms(b)}`); assert.equal(b.notes.filter(x => x.kind === 'choir').length, a.notes.filter(x => x.kind === 'choir').length + 1);
});
test('whatever comes in, nothing is written or read where it should not be', () => {
  const checked = build(48, ['-g', '-fsanitize=address,undefined', '-fno-sanitize=shift', '-fno-sanitize-recover=all']); let seed = 1; const chance = n => (seed = Math.imul(seed, 1664525) + 1013904223 | 0, Math.floor((seed >>> 0) / 2 ** 32 * n)), what = [];
  for (let at = 0; at < 25 * RATE; at += chance(900)) { const w = chance(40); what.push(w < 1 ? [at, 0, chance(4) ? 1 : 0, 0] : w < 3 ? [at, 1, chance(16), 0] : w < 4 ? [at, 4, 0, chance(1000)] : w < 20 ? [at, 2, chance(4), chance(256)] : [at, 3, chance(4), chance(4)]); }
  const a = fm1(checked, 26, 890, what); assert.ok(a.notes.length > 300 && a.L.every(Number.isFinite), `${a.notes.length}`);
});
