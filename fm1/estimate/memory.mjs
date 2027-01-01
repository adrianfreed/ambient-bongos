// For the sound, a later step: what the piece's engine holds in memory, as written at 48 kHz, and what it needs of that at the FM-1's 44.1 kHz.
// node fm1/estimate/memory.mjs
// Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE.
import { Hall, Sound } from '../../piece/sound.js';
import { begins, STEPS, lasts } from '../../piece/score.js';
const kb = n => (n / 1024).toFixed(0) + ' KB';
for (const rate of [48000, 44100]) {
  const s = new Sound(rate), h = s.hall, smear = h.smear.flat().reduce((a, x) => a + x.x.length, 0), lines = h.length.reduce((a, n) => a + n + 50, 0);
  let longest = 0; for (let t = 0; t < STEPS; t++) longest = Math.max(longest, 4 * lasts(t)); const apart = Math.ceil(0.75 * longest * rate) + 2;
  console.log(rate, 'as written: hall', kb(h.lines.byteLength), 'smear', kb(smear * 4), 'echo', kb(s.echo.l.byteLength * 3), 'noise', kb(s.noise.byteLength));
  console.log('   what is needed of it, samples: hall', lines, 'smear', smear, 'echo, longest', apart, 'x 3; in 16 bits: hall', kb(lines * 2), 'smear', kb(smear * 2), 'echo', kb(apart * 3 * 2), 'sum', kb((lines + smear + apart * 3) * 2),
    '; echo at half the rate', kb(apart * 3), 'sum', kb((lines + smear) * 2 + apart * 3));
}
