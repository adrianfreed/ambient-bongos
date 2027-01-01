// For the sound, a later step: how many notes ring at once in the piece, at rest and with one or four sets of bongos. Some 13 s.
// node fm1/estimate/notes.mjs
// Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE.
import { Player } from '../../piece/player.js';
const B = 128, R = 44100;
for (const [name, sets, every, secs] of [['at rest', [0], 0, 240], ['one set, 4 strikes a second', [0], 1 / 4, 60], ['one set, 10 strikes a second', [0], 1 / 10, 60], ['four sets, 16 a second', [0, 1, 2, 3], 1 / 16, 60], ['four sets, 40 a second', [0, 1, 2, 3], 1 / 40, 60]]) {
  const p = new Player(R), L = new Float64Array(B), M = new Float64Array(B); p.take({ sets }); p.take({ go: true }); let next = 0, k = 0; const seen = [], throats = [];
  for (let t = 0; t < secs; t += B / R) { if (every && t >= next) { const s = sets[(k >> 2) % sets.length]; p.take({ hit: [s, k % 4] }); p.take({ mic: [s, 129] }); k++; next += every; } p.render(L, M); if (t > 10) { seen.push(p.sound.notes.filter(n => n.on && n.wait <= 0).length); throats.push(p.sound.singers.reduce((a, c) => a + c.throats.filter(x => x.on && x.wait <= 0).length, 0)); } }
  seen.sort((a, b) => a - b); throats.sort((a, b) => a - b); console.log(name.padEnd(30), 'notes: middle', seen[seen.length >> 1], 'most', seen.at(-1), ' sung notes: middle', throats[throats.length >> 1], 'most', throats.at(-1));
}
