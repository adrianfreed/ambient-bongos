/* player.js: the score and its sound together, BLOCK samples at a time. What happens outside comes in through take(), what a panel shows
   goes out through state(). worklet.js runs it in a page, play.mjs without one.
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE. */
import { Score, begins, stepAt } from './score.js';
import { BLOCK, Sound } from './sound.js';

const BELLS = [-0.8, 0.7, -0.4, 0.9, 0.2, -0.6];       // where the six bells hang, -1 left .. 1 right. CHOSEN
const UP_S = 1.5, DOWN_S = 1.2;                        // how it comes and goes. CHOSEN
export const TELL_S = 0.05;                            // from one state to the next: 20 a second are enough for the eye

export class Player {
  constructor(rate) {
    this.rate = rate; this.score = new Score(); this.sound = new Sound(rate); this.air = Array(8).fill(0);
    this.at = this.due = 0;              // samples so far, and when the next step of the score begins
    this.going = false; this.level = 0; this.set = 0.7; this.loud = 0;  // whether it plays, and how far it has come in or gone out, 0..1
    this.volume = this.wanted = 1;
  }

  /** Something from outside, any of: sets, the numbers of the bongos that are there; hit: [set, half]; mic: [set, level]; go, whether to play;
      to, where in the 15 minutes, s; volume, 0..1, 0.7 being as it was made. */
  take({ sets, hit, mic, go, to, volume }) {
    const { score, sound } = this, now = this.at / this.rate;
    if (sets) score.lineUp(sets.length ? [...sets].sort((a, b) => a - b) : [0]);      // with none there is one to click
    if (to !== undefined) score.t = stepAt(to);
    if (volume !== undefined) { this.set = volume; this.wanted = 2 * volume ** 2; }
    if (go !== undefined && go !== this.going) {
      this.going = go; this.due = this.at; if (!go) sound.hush(); else if (score.parts) sound.sing(score.parts, 0, true);
    }
    if (!this.going) return;
    if (mic) { score.mic(...mic, now); this.breathe(0.02); }
    if (hit) { const n = score.hit(...hit, now); if (n) sound.note(n, 0, this.place(n.v), true); }
  }

  /** Where a voice's runs come from: as the drums stand, from left to right, and the voices of one drum side by side. */
  place(v) {
    const { drums } = this.score, n = drums.length, d = drums.findIndex(({ voices }) => voices.includes(v));
    return (n > 2 ? 0.75 : 0.45) * (2 * d / (n - 1) - 1) + [0, 0.2, -0.2, 0.1][drums[d].voices.indexOf(v)];
  }
  breathe(more = -1) {                   // more: only what has grown by so much
    this.score.air.forEach((x, v) => { if (x > this.air[v] + more && Math.abs(x - this.air[v]) > 0.005) this.sound.air(v, this.air[v] = x); });
  }
  /** One step of the score, at samples from now; how long it is, s. */
  step(at) {
    const { score, sound } = this, soon = score.since < 40 && score.t > 0, o = score.step(); sound.beat = 4 * o.s;
    if (o.choir) sound.sing(o.choir, at, soon);
    if (o.choir || o.t % 4 === 0) sound.shape(o.f, score, 4 * o.s);
    for (const n of o.notes) sound.note(n, at, n.kind === 'bell' ? BELLS[n.v] : this.place(n.v));
    this.breathe();
    return o.s;
  }

  /** The next BLOCK samples of both channels. False: it is silent, and nothing had to be computed. */
  render(L, R) {
    if (!this.going && !this.level) { L.fill(0); R.fill(0); return false; }
    while (this.going && this.due < this.at + BLOCK) this.due += this.step(this.due - this.at) * this.rate;
    const { level, volume } = this, by = BLOCK / this.rate;
    this.level = this.going ? Math.min(1, level + by / UP_S) : Math.max(0, level - by / DOWN_S); this.volume += (this.wanted - volume) * (1 - Math.exp(-by / 0.02));
    this.sound.render(L, R, level * volume, this.level * this.volume); this.at += BLOCK;
    for (let i = 0; i < BLOCK; i++) this.loud = Math.max(this.loud, Math.abs(L[i]), Math.abs(R[i]));
    return true;
  }

  /** What a panel shows. loud: the highest sample since the last state; runs: for each voice null, or which way its run goes. */
  state() {
    const { score: s, loud } = this; this.loud = 0;
    return { going: this.going, loud, seconds: begins(s.t), volume: this.set, pull: s.pull, chord: s.chord?.name, front: s.front, back: s.back, runs: s.runs.map((r, v) => r && s.way(v)) };
  }
}
