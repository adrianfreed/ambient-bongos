/* worklet.js: the piece in a page's audio thread. Messages to it are the player's (player.js, take); its state comes back.
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import { Player, TELL_S } from './player.js';
import { BLOCK } from './sound.js';

const EVERY = Math.round(TELL_S * sampleRate / BLOCK);

registerProcessor('piece', class extends AudioWorkletProcessor {
  constructor() { super(); this.player = new Player(sampleRate); this.n = 0; this.port.onmessage = e => this.player.take(e.data); }
  process(_, [[L, R]]) {
    this.player.render(L, R); if (++this.n % EVERY === 0) this.port.postMessage(this.player.state());
    return true;
  }
});
