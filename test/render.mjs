/* The piece as a WAV file, with made-up strikes, computed as play.mjs does.
     node test/render.mjs OUT.wav [--seconds 60] [--from 0] [--hits "5:1 5.5:1 6:0/1"] [--loud 70] [--sets 0] [--only choir|bells|runs] [--rate 48000]
   --from: where in the 15 minutes, s. --hits: second:half or second:half/set; halves: 0 left far, 1 left near, 2 right far, 3 right near.
   --loud: how loud the microphone hears each, 0..255.
   How much a second of sound takes to compute (README.md): /usr/bin/time -l, on a Mac, says how many "instructions retired"; those of --seconds 180
   less those of --seconds 60, divided by 120. As hard as can be, 40 strikes a second on four sets:
     --sets 0,1,2,3 --loud 255 --hits "$(awk 'BEGIN { for (i = 0; i < 7200; i++) printf "%.3f:%d/%d ", i / 40, i % 4, int(i / 4) % 4 }')" */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Player } from '../piece/player.js';
import { BLOCK } from '../piece/sound.js';

/** What a set's microphone hears of a strike, d s after it: up within 24 ms, then away. MADE UP after the recordings. */
export const heard = (loud, d) => 10 + (loud - 10) * Math.min(1, d / 0.024) * Math.exp(-Math.max(0, d - 0.024) / 0.05);

/** Both channels, and what happened: the player, the notes. hits: [s, half, set]. each: called before each block. */
export function render({ seconds = 60, from = 0, hits = [], loud = 70, sets = [0], only = '', rate = 48000, each = () => {} } = {}) {
  const p = new Player(rate), n = Math.ceil(seconds * rate / BLOCK) * BLOCK, L = new Float32Array(n), R = new Float32Array(n), notes = [], { sound } = p;
  const note = sound.note.bind(sound), sing = sound.sing.bind(sound);
  sound.note = (x, at, place, now) => { notes.push({ at: (p.at + at) / rate + x.late, kind: x.kind, v: x.v, midi: x.midi, vel: x.vel, now: !!now }); if (!only || only === (x.kind === 'bell' ? 'bells' : 'runs')) note(x, at, place, now); };
  sound.sing = (parts, at, soon) => { notes.push({ at: (p.at + at) / rate, kind: 'choir', parts, chord: p.score.chord.name }); sing(parts, at, soon); };
  if (only && only !== 'choir') for (const s of sound.singers) s.left = s.right = 0;
  p.take({ sets, to: from, go: true }); p.level = 1;
  const events = hits.flatMap(([t, half, set = 0]) => [{ t, hit: [set, half] }, ...Array.from({ length: 59 }, (_, i) => ({ t: t + (i + 1) * 0.008, mic: [set, heard(loud, (i + 1) * 0.008)] }))]).sort((a, b) => a.t - b.t);
  for (let i = 0, k = 0; i < n; i += BLOCK) {
    while (k < events.length && events[k].t * rate <= i) p.take(events[k++]);
    each(p, i / rate); p.render(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK));
  }
  return { L, R, rate, notes, player: p };
}

export function wav({ L, R, rate }) {
  const b = Buffer.alloc(44 + 4 * L.length);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 4 * L.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28);
  b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(4 * L.length, 40);
  for (let i = 0; i < L.length; i++) { b.writeInt16LE(Math.round(32767 * L[i]), 44 + 4 * i); b.writeInt16LE(Math.round(32767 * R[i]), 46 + 4 * i); }
  return b;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2], opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
  if (!out || out.startsWith('--')) { console.error('node test/render.mjs OUT.wav [--seconds N] [--from S] [--hits "t:half ..."] [--loud L] [--sets 0,1] [--only PART] [--rate HZ]'); process.exit(2); }
  const t = performance.now(), r = render({ seconds: +opt('seconds', 60), from: +opt('from', 0), loud: +opt('loud', 70), only: opt('only', ''), rate: +opt('rate', 48000), sets: opt('sets', '0').split(',').map(Number),
    hits: opt('hits', '').split(/\s+/).filter(Boolean).map(x => x.split(/[:/]/).map(Number)) }), took = (performance.now() - t) / 1000;
  fs.writeFileSync(out, wav(r)); const most = r.L.reduce((m, x, i) => Math.max(m, Math.abs(x), Math.abs(r.R[i])), 0);
  console.log(`${out}: ${(r.L.length / r.rate).toFixed(0)} s of sound computed in ${took.toFixed(2)} s, ${r.notes.length} notes and chords, highest sample ${(20 * Math.log10(most)).toFixed(1)} dBFS`);
}
