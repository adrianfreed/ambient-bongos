/* play.mjs: the piece without a page, for a Raspberry Pi. bongos.py --play starts it:  node play.mjs RATE STATES
   In: on each line of stdin a message for the player (player.js, take). Out: the sound on stdout, 16 bits, left and right, RATE samples a second, as fast as
   it is taken from there; and on file descriptor STATES what a panel shows, a line each. It ends when stdin or stdout is closed.
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import fs from 'node:fs';
import { Player, TELL_S } from './player.js';
import { BLOCK } from './sound.js';

const rate = +process.argv[2] || 48000, states = +process.argv[3] || 0, every = Math.round(TELL_S * rate / BLOCK);
const player = new Player(rate), L = new Float32Array(BLOCK), R = new Float32Array(BLOCK), out = new Int16Array(2 * BLOCK), bytes = new Uint8Array(out.buffer);
let left = '', n = 0;

process.stdin.setEncoding('utf8').on('data', text => {
  const lines = (left + text).split('\n'); left = lines.pop();
  for (const line of lines) player.take(JSON.parse(line));
}).on('end', () => process.exit(0));

(function on() {
  player.render(L, R); for (let i = 0; i < BLOCK; i++) { out[2 * i] = Math.round(32767 * L[i]); out[2 * i + 1] = Math.round(32767 * R[i]); }
  try { for (let i = 0; i < bytes.length;) i += fs.writeSync(1, bytes, i); } catch { process.exit(1); }        // waits here until there is room again: that is its clock
  if (states && ++n % every === 0) try { fs.writeSync(states, JSON.stringify(player.state()) + '\n'); } catch { /* nobody is reading just now */ }
  setImmediate(on);                                  // and in between the messages come in
})();
