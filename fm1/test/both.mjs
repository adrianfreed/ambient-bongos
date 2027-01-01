/* The same strikes for the piece as ../../piece has it and for the FM-1's (piece.c): what each played, and how it sounds.
   Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Player } from '../../piece/player.js';
import { BLOCK } from '../../piece/sound.js';
import { heard } from '../../test/render.mjs';

export const RATE = 44100, FM1 = fileURLToPath(new URL('..', import.meta.url)), BUILD = FM1 + 'build/';
fs.mkdirSync(BUILD, { recursive: true });

/** piece.c with room for so many notes at once. */
export function build(notes, more = []) {
  const to = `${BUILD}piece-${notes}${more.length ? '-checked' : ''}`;
  execFileSync('cc', ['-std=c11', '-O2', '-ffp-contract=off', '-Wall', '-Wextra', '-Werror', '-DPLAT_HOST', `-DNOTES=${notes}`, ...more, `-I${FM1}base/include`, `-I${FM1}app`, '-o', to,
    `${FM1}test/piece.c`, `${FM1}app/score.c`, `${FM1}app/player.c`], { stdio: 'inherit' });
  return to;
}
/** hits: [s, half, set]; loud: how loud the microphone hears each. As rows [sample, what, a, b] of what comes in, in order. */
export function events({ hits = [], loud = 70, sets = [0], more = [] }) {
  const all = [[0, 1, sets.reduce((a, s) => a | 1 << s, 0), 0], ...more];
  for (const [t, half, set = 0] of hits) {
    all.push([Math.round(t * RATE), 3, set, half]);
    for (let i = 1; i < 60; i++) all.push([Math.round((t + i * 0.008) * RATE), 2, set, Math.round(heard(loud, i * 0.008))]);
  }
  return all.sort((a, b) => a[0] - b[0]);
}
/** sounds: false leaves the sound out, which takes most of the time. */
export function original(seconds, from, what, sounds = true) {
  const p = new Player(RATE), n = Math.ceil(seconds * RATE / BLOCK) * BLOCK, L = new Float32Array(n), R = new Float32Array(n), notes = [], { sound } = p, { note, sing } = sound; let k = 0, most = 0, now = 0;
  sound.note = (x, at, place, own) => { notes.push({ kind: x.kind === 'bell' ? 'bell' : own ? 'now' : 'run', at: now + at + x.late * RATE, v: x.v, midi: x.midi, vel: x.vel, long: x.long, place }); note.call(sound, x, at, place, own); };
  sound.sing = (parts, at, soon) => { notes.push({ kind: 'choir', at: now + at, chord: p.score.chord.name, parts: [...parts] }); sing.call(sound, parts, at, soon); };
  if (!sounds) sound.render = () => {};
  const take = ([, w, a, b]) => p.take(w === 1 ? { sets: [0, 1, 2, 3].filter(i => a >> i & 1) } : w === 2 ? { mic: [a, b] } : w === 3 ? { hit: [a, b] } : w === 4 ? { to: b } : { go: !!a });
  for (let i = 0; i < n; i += BLOCK) {
    now = i; while (k < what.length && what[k][0] <= i) take(what[k++]);
    if (!i) { p.take({ to: from, go: true }); p.level = 1; }
    p.render(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK)); most = Math.max(most, sound.notes.filter(x => x.on).length);
  }
  return { L, R, notes, most };
}
/** cores: 2, 1, or 0 for the notes alone. limit: how many notes may ring from half way on; later: how many did. */
export function fm1(program, seconds, from, what, cores = 2, limit = 0) {
  const at = `${program}-${process.pid}-${Math.random().toString(36).slice(2)}`;
  execFileSync(program, [seconds, from, at + '.raw', at + '.txt', cores, limit].map(String), { input: what.map(x => x.join(' ')).join('\n') + '\n', maxBuffer: 1 << 28 });
  const bytes = fs.readFileSync(at + '.raw'), both = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4), L = new Float32Array(both.length / 2), R = new Float32Array(L.length), notes = []; let most = 0, later = 0;
  for (let i = 0; i < L.length; i++) { L[i] = both[2 * i]; R[i] = both[2 * i + 1]; }
  for (const line of fs.readFileSync(at + '.txt', 'utf8').trim().split('\n')) {
    const [kind, ...x] = line.split(' ');
    if (kind === 'most') [most, later] = x.map(Number);
    else if (kind === 'choir') notes.push({ kind, at: +x[0], chord: `${x[1].replace('#', '♯')} ${x[2].toLowerCase()}`, parts: x.slice(3).map(Number) });
    else notes.push({ kind, at: +x[0], v: +x[1], midi: +x[2], vel: +x[3], long: +x[4], place: +x[5] });
  }
  fs.truncateSync(at + '.raw'); return { L, R, notes, most, later };
}
/** How far b is from a, dB below a's own level. */
export function off(a, b) {
  let d = 0, e = 0; for (const c of ['L', 'R']) for (let i = 0; i < a[c].length; i++) { d += (a[c][i] - b[c][i]) ** 2; e += a[c][i] ** 2; }
  return 10 * Math.log10(d / e);
}
