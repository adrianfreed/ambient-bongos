/* What README.md says of the piece, checked on its notes (piece/score.js), without sound:  node --test test/score.test.mjs
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { LOOP_S, NOTE, STEPS, Score, VOICES, band, begins, deal, lasts, stepAt } from '../piece/score.js';

const ALL = [0, 1, 2, 3], ok = assert.ok, eight = [...VOICES.keys()];
/** Plays for so many seconds. Until playing is over, every gap seconds, each of who(k) is struck: [set, half]; level: how loud the microphone hears it. */
function play(seconds, { gap = 1, who = () => [], level = 60, playing = Infinity, sets = ALL } = {}) {
  const s = new Score(sets), o = { s, runs: [], heard: new Set(), chords: {}, home: 0 }; let now = 0, next = 0.3, k = 0;
  while (now < seconds) {
    const r = s.step(), end = now + r.s; for (const n of r.notes) { o.heard.add(n.midi % 12); if (n.kind === 'run') o.runs.push({ ...n, at: now }); }
    s.parts.forEach(m => o.heard.add(m % 12)); o.chords[s.chord.name] = (o.chords[s.chord.name] ?? 0) + r.s / seconds; o.home += (s.home.minor ? 0 : 1) * r.s / seconds;
    for (; next < end && next < playing; next += gap) for (const [set, half] of who(k++)) {
      const n = s.hit(set, half, next); o.runs.push({ ...n, at: next }); o.heard.add(n.midi % 12); s.mic(set, level, next + 0.02); for (let i = 1; i < 12; i++) s.mic(set, 10, next + 0.1 + i * 0.008);
    }
    now = end;
  }
  return o;
}
const up = (runs, v) => { const r = runs.filter(n => n.v === v), moves = r.slice(1).map((n, i) => n.midi - r[i].midi).filter(Boolean); return moves.filter(d => d > 0).length / moves.length; };
const going = s => s.runs.filter(Boolean).length, percent = x => `${(100 * x).toFixed(0)} %`;

test('it lasts 15 minutes and comes round after that, not sooner', () => {
  const s = new Score(), all = [], bells = Array.from({ length: 6 }, () => new Set());
  for (let i = 0; i < 2 * STEPS; i++) { const r = s.step(); all.push(JSON.stringify([r.notes, r.choir])); r.notes.forEach(n => bells[n.v].add(i)); }
  ok(all.slice(0, STEPS).every((x, i) => x === all[i + STEPS]), 'the second loop is the first one again');
  for (const p of [2, 3, 5, 7]) ok(all.slice(0, STEPS).some((x, i) => x !== all[(i + STEPS / p) % STEPS]), `not after 1/${p} of it already`);
  // how long after each of its notes a bell has one again, over the seam too
  const every = bells.map(b => { let d = 1; while (d < STEPS && ![...b].every(x => x >= STEPS || b.has(x + d))) d++; return d; }), both = (a, b) => { let x = a; while (x % b) x += a; return x; };
  ok(new Set(every).size === 6 && every.every(d => d < 200) && every.reduce(both) === STEPS, `six bells, each after a time of its own (${every} sixteenths), together again only then`);
});

test('the tempo goes from 45 beats a minute to 75 and back, never by a jump', () => {
  const all = Array.from({ length: STEPS }, (_, t) => 15 / lasts(t)), sum = all.reduce((a, x) => a + 15 / x, 0);
  ok(LOOP_S === 900 && Math.abs(sum - 900) < 1e-6 && Math.abs(begins(STEPS) - 900) < 1e-6, `${sum} s`);
  assert.deepEqual([0, STEPS / 2, STEPS - 1].map(t => Math.round(all[t])), [45, 75, 45]);
  ok(all.every((x, t) => !t || ((t < STEPS / 2 ? x > all[t - 1] : t > STEPS / 2 ? x < all[t - 1] : true) && Math.abs(x - all[t - 1]) < 0.05)));
  ok(Array.from({ length: LOOP_S }, (_, s) => Math.floor(begins(stepAt(s))) === s).every(Boolean), 'set to any second, it is in that second');
});

test('the table of voices in README.md is the score\'s', () => {
  const name = m => NOTE[m % 12] + (Math.floor(m / 12) - 1), range = (v, e) => band(v, e).map(name).join('–');
  const has = (n, v) => deal(n).flatMap((voices, d) => voices.includes(v) ? [`${(d >> 1) + 1} ${d % 2 ? 'right' : 'left'}`] : []).join(' and ');
  const table = [...fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8').matchAll(/^\| (\w+ [12]) \| ([^|]+) \| ([^|]+) \| (\d \w+) \| (\d \w+) \| (\d \w+) \| (\d \w+) \|$/gm)].map(m => m.slice(1));
  assert.deepEqual(table, eight.map(v => [VOICES[v].name, range(v, 0), range(v, 1), ...[1, 2, 3, 4].map(n => has(n, v))]));
  for (let n = 0; n < 13; n++) { const all = deal(n).flat(); ok(deal(n).every(x => x.length) && all.length === (n && Math.max(8, 2 * n)) && new Set(all).size === (n && 8), `${n} sets: every drum has a voice, every voice a drum`); }
});

test('the harmony: only the notes of D major; at home in D major, left drums pull to B minor, right ones back', () => {
  const D_MAJOR = [1, 2, 4, 6, 7, 9, 11], drums = halves => ({ gap: 2, who: k => [[k % 4, halves[(k >> 2) % halves.length]]] });
  const nobody = play(900), left = play(900, drums([0, 1])), right = play(900, drums([2, 3])), hard = play(900, { gap: 0.2, who: k => [[k % 4, (k * 7 >> 2) % 4]], level: 129 });
  for (const o of [nobody, left, right, hard]) assert.deepEqual([...o.heard].sort((a, b) => a - b), D_MAJOR);
  const most = o => Object.entries(o.chords).sort((a, b) => b[1] - a[1])[0][0], D = o => o.chords['D major'] ?? 0, B = o => o.chords['B minor'] ?? 0;
  assert.deepEqual([nobody, left, right].map(most), ['D major', 'B minor', 'D major']);
  ok(nobody.home > 0.95 && right.home > 0.99 && left.home < 0.1, `at home in D major ${[nobody, left, right].map(o => percent(o.home))}`);
  ok(D(right) > 1.2 * D(nobody) && D(left) < 0.05 && B(nobody) < 0.1 && B(right) < 0.05 && B(left) > 0.3, `D major ${[nobody, left, right].map(o => percent(D(o)))}, B minor ${[nobody, left, right].map(o => percent(B(o)))}`);
  // and how soon: from rest with left drums, then with right ones
  const s = new Score(ALL); let now = 0; const until = (half, minor) => { const from = now; for (let k = 0; s.home?.minor !== minor && now < from + 60; k++) { now += s.step().s; if (k % 4 === 0) s.hit(k % 16 / 4, half, now); } return now - from; };
  const there = until(1, true), back = until(3, false); ok(there < 10 && back < 15, `to B minor in ${there.toFixed(1)} s, back in ${back.toFixed(1)} s, a strike a beat`);
});

test('each drum has its own voice: up from the front half, down from the back half, both ways from both', () => {
  for (const v of eight) {
    const at = half => [v >> 1, 2 * (v % 2) + half], full = band(v, 1), rest = band(v, 0), of = who => play(45, { gap: 0.8, who }).runs, [back, front, both] = [of(() => [at(0)]), of(() => [at(1)]), of(k => [at(k % 2)])];
    ok(back.length > 60 && [back, front, both].flat().every(n => n.v === v && n.midi >= Math.min(full[0], rest[0]) && n.midi <= Math.max(full[1], rest[1])), `${VOICES[v].name}: no other one, and inside its range`);
    ok(up(front, v) > 0.7 && up(back, v) < 0.3 && up(both, v) > 0.35 && up(both, v) < 0.65, `${VOICES[v].name}: ${[front, back, both].map(r => percent(up(r, v)))} up`);
    const hard = play(30, { gap: 0.15, level: 129, who: k => [at(k % 2)] }); ok(hard.runs.some(n => n.midi < rest[0] || n.midi > rest[1]), `${VOICES[v].name}: played hard it goes beyond its octave at rest`);
    const one = new Score(ALL); one.step(); one.hit(...at(0), 0); for (let i = 0; i < 6; i++) one.step();
    ok(one.glow[v] > 0.02 && one.glow[v] === Math.max(...one.glow) && hard.s.glow[v] > 0.6, `${VOICES[v].name}: its singer hears the drum, the more the harder`);
  }
});

test('more strikes and louder ones bring more notes, and it comes to rest by itself', () => {
  const rate = opt => play(240, { who: k => [[k % 2, (k * 3 >> 1) % 4]], ...opt }).runs.length / 240 - 1 / (opt.gap ?? 1), r = [4, 1, 0.5, 0.125].map(gap => rate({ gap }));
  ok(r.every((x, i) => !i || x > 1.2 * r[i - 1]), `notes a second beside their own: ${r.map(x => x.toFixed(1))}`);
  const [soft, hard] = [25, 129].map(level => rate({ gap: 0.5, level })); ok(hard > 1.2 * soft, `${soft.toFixed(1)} and ${hard.toFixed(1)} a second`);
  const o = play(180, { gap: 0.25, who: k => [[k % 4, k % 3]], level: 129, playing: 30 }), last = Math.max(...o.runs.map(n => n.at)) - 30;
  ok(last > 10 && last < 60, `the runs are over ${last.toFixed(0)} s after the last strike`); ok(o.s.life < 0.05 && Math.max(...o.s.glow) < 0.01, 'and after two and a half minutes all is as before');
});

test('the microphone tells how loud a strike was, and opens the singers without one', () => {
  // its sound a report before the strike, with it or after it: the same; but not a sound that was over before
  const energy = when => { const s = new Score([0]); s.step(); for (let i = -5; i < 6; i++) { if (!i) s.hit(0, 1, 5); s.mic(0, i === when ? 129 : 10, 5 + i * 0.008); } return s.energy(0); }, [gone, before, at, after] = [-5, -1, 0, 2].map(energy);
  ok(before === at && at === after && gone < 0.1 && at > 0.25, `${[before, at, after, gone]}`);
  const both = new Score(ALL), alone = new Score(ALL); for (const s of [both, alone]) { s.step(); s.hit(1, 1, 5); if (s === both) s.hit(1, 3, 5); s.mic(1, 129, 5.01); }
  ok(both.energy(2) === both.energy(3) && both.energy(2) === alone.energy(2), 'both drums of a set at once: each was that loud');
  for (const sets of [ALL, [0]]) { const s = new Score(sets); for (let i = 0; i < 40; i++) { s.step(); for (let j = 0; j < 30; j++) s.mic(0, 110, i); } eight.forEach(v => ok(sets.length === 1 || v < 2 ? s.glow[v] > 0.15 : true, VOICES[v].name)); ok(s.runs.every(x => !x), 'and brings in no run'); }
});

test('one set has all eight voices, whichever socket it is in', () => {
  const one = (gap, who, opt) => play(60, { gap, who, sets: [0], ...opt }), turns = k => [[0, k * 3 % 4]], seldom = one(4, turns), often = one(0.5, turns);
  assert.deepEqual([going(seldom.s), going(often.s)], [2, 8], 'a strike every four seconds keeps two going, two a second all of them');
  for (const at of [1, 3, 9]) assert.deepEqual(one(0.5, k => [[at, k * 3 % 4]], { sets: [at] }).runs, often.runs);
  for (const [half, mine] of [[0, [0, 1, 4, 5]], [1, [0, 1, 4, 5]], [2, [2, 3, 6, 7]], [3, [2, 3, 6, 7]]]) {
    const o = one(0.4, () => [[0, half]]), own = o.runs.filter(n => n.vel >= 0.45 && n.late === 0);
    ok(o.runs.every(n => mine.includes(n.v)) && mine.every(v => half % 2 ? up(o.runs, v) > 0.7 : up(o.runs, v) < 0.3), `half ${half}: only its drum's four, all the same way`);
    ok(own[0].v === mine[0] && mine.every(v => own.filter(n => n.v === v).length > 0.1 * own.length), `half ${half}: each of the four answers in its turn`);
  }
});

test('sets come and go while it plays', () => {
  const s = new Score([0]), drum = (sets, steps) => { for (let i = 0; i < steps; i++) { s.step(); for (const set of sets) { s.hit(set, i % 4, i); s.mic(set, 100, i + 0.01); } } }, all = () => JSON.stringify([s.front, s.back, s.runs, s.life]);
  drum([0], 100); let was = all(); s.lineUp([0, 2]); ok(going(s) === 8 && all() === was, 'one comes: what sounds goes on');
  s.front.fill(0); s.back.fill(0); s.hit(2, 0, 200); ok(s.back[2] > 0 && s.back.every((x, v) => v === 2 || x === 0), 'and it has voices of its own'); drum([0, 2], 100);
  s.lineUp([2]); was = all(); ok(s.hit(0, 1, 300) === null && (s.mic(0, 129, 300.01), all() === was), 'one goes: nothing hears it any more');
  s.lineUp([]); ok(s.hit(2, 1, 400) === null); let last = 0; for (let now = 0; now < 120;) { const r = s.step(); now += r.s; if (r.notes.some(n => n.kind === 'run')) last = now; } ok(last > 5 && last < 60, `none is left: the runs are over in ${last.toFixed(0)} s`);
  const six = new Score([0, 1, 2, 3, 4, 5]); six.step(); assert.deepEqual([0, 1, 2, 3].map(h => six.hit(4 + (h >> 1), h, 0).v), [0, 0, 3, 3], 'a fifth and a sixth have voices of the first and the second');
});
