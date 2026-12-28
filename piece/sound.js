/* sound.js: how the piece sounds. Two choirs of four singers, bells, the notes of the runs, echoes and a hall, computed sample by sample
   in plain JavaScript: the same file plays in a page (worklet.js) and without one (play.mjs). score.js says which notes.
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE.

   PARAMETERS. All levels and times are CHOSEN, to be judged by ear, but for these: where a mouth rings when it sings u, o and a, its first
   four formants as [Hz, dB, bandwidth Hz], from the Csound manual, appendix D (csound.com/docs/manual/MiscFormants.html, read 2026-12-28). */
import { VOICES } from './score.js';

const BASS = [[[350, 0, 40], [600, -20, 80], [2400, -32, 100], [2675, -28, 120]], [[400, 0, 40], [750, -11, 80], [2400, -21, 100], [2600, -20, 120]], [[600, 0, 60], [1040, -7, 70], [2250, -9, 110], [2450, -9, 120]]];
const TENOR = [[[350, 0, 40], [600, -20, 60], [2700, -17, 100], [2900, -14, 120]], [[400, 0, 70], [800, -10, 80], [2600, -12, 100], [2800, -12, 130]], [[650, 0, 80], [1080, -6, 90], [2650, -7, 120], [2900, -8, 130]]];
const ALTO = [[[325, 0, 50], [700, -12, 60], [2530, -30, 170], [3500, -40, 180]], [[450, 0, 70], [800, -9, 80], [2830, -16, 100], [3500, -28, 130]], [[800, 0, 80], [1150, -4, 90], [2800, -20, 120], [3500, -36, 130]]];
const SOPRANO = [[[325, 0, 50], [700, -16, 60], [2700, -35, 170], [3800, -40, 180]], [[450, 0, 40], [800, -11, 80], [2830, -22, 100], [3800, -22, 120]], [[800, 0, 80], [1150, -6, 90], [2900, -32, 120], [3900, -20, 130]]];
const between = (a, b) => a.map((vowel, i) => vowel.map((f, j) => f.map((x, k) => (x + b[i][j][k]) / 2)));     // it has no baritone and no mezzo
const MOUTHS = [BASS, between(BASS, TENOR), TENOR, between(ALTO, SOPRANO)];
const PLACES = [-0.55, 0.25, -0.25, 0.55, 0.45, -0.35, 0.35, -0.45];                         // the eight singers, -1 left .. 1 right: each choir from side to side
const FOLDS = [{ cents: -1.5, level: 1, beats: 5.3 }, { cents: 6, level: 0.5, beats: 4.7 }];  // two of each: out of tune, vibratos a second
/* What each voice's runs are played on. ratio: the partial that colours it; index: how much of it; ring: how long it lasts; dB. */
const RUNS = [
  { ratio: 1, index: 1, ring: 1.2, dB: -18 }, { ratio: 2, index: 1, ring: 1, dB: -20 }, { ratio: 3, index: 0.9, ring: 1, dB: -21 }, { ratio: 4, index: 0.8, ring: 0.9, dB: -22 },
  { ratio: 2, index: 0.6, ring: 1.6, dB: -18 }, { ratio: 1, index: 0.7, ring: 1.4, dB: -20 }, { ratio: 5, index: 0.7, ring: 0.8, dB: -21 }, { ratio: 7, index: 0.5, ring: 1.3, dB: -22 }];
const LEVEL = { choir: -21, breath: -6, bells: -16, hall: -3, echo: -3 };                    // dB
const TO_HALL = { choir: -3, bells: -4, runs: -7, echo: -6 };                                // how much of each goes there, dB
/* The hall: 16 delays that feed each other, 34 to 108 ms, as primes at 48 kHz, so that no two of them ever agree. A low note in it is 60 dB
   down after low seconds, one at above Hz after high seconds. smear: the short delays, ms, that a sound goes through first. drift: by how
   many samples each delay gets longer and shorter all the time, or the hall would ring at notes of its own: with 24 it is nearly as even as
   noise (the mean square of its spectrum's power 2.3 to 3 times the square of the mean, noise 2, without drift 3.4 to 7.3), and the echo of
   a tone of 880 Hz spreads by 5 cents in its first second and 12 in its third. */
const HALL = { ms: [1613, 1801, 1999, 2203, 2411, 2633, 2857, 3083, 3319, 3559, 3803, 4057, 4327, 4597, 4877, 5167].map(n => n / 48), low: 9, high: 5.5, above: 4000, smear: [4.7, 3.6, 12.7, 9.3, 23.1, 31.7], drift: 24, gain: 0.16 };
const PRESS = { from: -16, less: 0.6, gain: 9.7 };                                           // on the way out: from 16 dB down on, 2.5 dB more make 1 (less: 1 - 1 / 2.5), with a bend 12 dB wide; then all of it louder, dB
const AHEAD = 96;                                                                            // what holds back sees a peak so many samples before it comes out: 2 ms
const NOTES = 96;                                                                            // of bells and runs at a time; one more takes the place of the faintest
export const BLOCK = 128;                                                                    // samples, what a browser asks for at a time

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, x) => a + (b - a) * x;
const hz = (midi, cents = 0) => 440 * 2 ** ((midi - 69 + cents / 100) / 12), gain = dB => 10 ** (dB / 20);
const SINE = Float64Array.from({ length: 4097 }, (_, i) => Math.sin(2 * Math.PI * i / 4096));     // one round, and its first value again

/** A filter with two states that stays sound while it is being changed: band, its peak at 1, and low (A. Simper's form of the state-variable filter). */
class Filter {
  constructor() { this.a = this.b = 0; this.k = this.a1 = this.a2 = this.a3 = 0; }
  set(f, q, rate) {
    const g = Math.tan(Math.PI * Math.min(f / rate, 0.45)); this.k = 1 / q; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
    return this;
  }
  band(from, to, g) {
    const { a1, a2, a3 } = this, out = g * this.k; let { a, b } = this;
    for (let i = 0; i < BLOCK; i++) { const d = from[i] - b, v = a1 * a + a2 * d, w = b + a2 * a + a3 * d; a = 2 * v - a; b = 2 * w - b; to[i] += out * v; }
    this.a = a; this.b = b;
  }
  low(from, to, g) {
    const { a1, a2, a3 } = this; let { a, b } = this;
    for (let i = 0; i < BLOCK; i++) { const d = from[i] - b, v = a1 * a + a2 * d, w = b + a2 * a + a3 * d; a = 2 * v - a; b = 2 * w - b; to[i] += g * w; }
    this.a = a; this.b = b;
  }
  high(x) {                              // in place
    const { a1, a2, a3, k } = this; let { a, b } = this;
    for (let i = 0; i < x.length; i++) { const d = x[i] - b, v = a1 * a + a2 * d, w = b + a2 * a + a3 * d; a = 2 * v - a; b = 2 * w - b; x[i] = x[i] - k * v - w; }
    this.a = a; this.b = b;
  }
}

/** Two sawteeth, never quite together, added to a block: a singer's vocal folds. */
function fold(to, from, s, inc, inc2, level2, a, da) {
  let { p, q } = s;
  for (let i = from; i < BLOCK; i++) {
    p += inc; if (p >= 1) p -= 1; q += inc2; if (q >= 1) q -= 1;
    let y = 2 * p - 1, z = 2 * q - 1;    // and their corners rounded, or they would whistle
    if (p < inc) { const t = p / inc; y -= t + t - t * t - 1; } else if (p > 1 - inc) { const t = (p - 1) / inc; y -= t * t + t + t + 1; }
    if (q < inc2) { const t = q / inc2; z -= t + t - t * t - 1; } else if (q > 1 - inc2) { const t = (q - 1) / inc2; z -= t * t + t + t + 1; }
    to[i] += a * (y + level2 * z); a += da;
  }
  s.p = p; s.q = q;
}

/** One note of two sine waves, one shaking the other's phase, added to two channels. */
function ring(l, r, from, s) {
  let { p, q, amp, index, rise } = s; const { dp, dq, up, fall, dull, left, right } = s;
  for (let i = from; i < BLOCK; i++) {
    const u = q * 4096, j = u | 0, x = SINE[j], w = (p + index * (x + (u - j) * (SINE[j + 1] - x))) * 4096 + 16384, h = w | 0, k = h & 4095, y = SINE[k], v = amp * (y + (w - h) * (SINE[k + 1] - y));
    l[i] += left * v; r[i] += right * v;
    p += dp; if (p >= 1) p -= 1; q += dq; if (q >= 1) q -= 1;
    if (rise > 0) { rise--; amp += up; } else amp *= fall;
    index *= dull;
  }
  s.p = p; s.q = q; s.amp = amp; s.index = index; s.rise = rise;
}

/** 16 delays that feed each other, each losing its high notes sooner than its low ones, and a few short ones before them that smear a sound. */
export class Hall {
  constructor(rate) {
    const at = ms => Math.max(1, Math.round(ms * rate / 1000)), loss = (s, n) => 10 ** (-3 * n / (s * rate)), c = Math.cos(2 * Math.PI * HALL.above / rate);
    this.rate = rate; this.length = Int32Array.from(HALL.ms, at); this.size = 1 << Math.ceil(Math.log2(at(Math.max(...HALL.ms)) + 2 * HALL.drift + 2));
    this.lines = new Float32Array(16 * this.size); this.at = 0; this.last = new Float64Array(16); this.x = new Float64Array(16);
    this.keep = Float64Array.from(this.length, n => loss(HALL.low, n));
    this.damp = Float64Array.from(this.length, n => { const r = (loss(HALL.high, n) / loss(HALL.low, n)) ** 2, m = 1 - r * c; return (m - Math.sqrt(m * m - (1 - r) ** 2)) / (1 - r); });
    this.smear = [1, 1.13].map(wider => HALL.smear.map((ms, i) => ({ x: new Float32Array(at(ms * wider)), at: 0, g: i < 4 ? 0.7 : 0.6 })));
    this.time = 0; this.drift = new Float64Array(16);
  }
  spread(x, lines) {
    for (let k = 0; k < lines.length; k++) {
      const s = lines[k], d = s.x, len = d.length, g = s.g; let at = s.at;
      for (let i = 0; i < BLOCK; i++) { const y = d[at], v = x[i] + g * y; d[at] = v; x[i] = y - g * v; if (++at === len) at = 0; }
      s.at = at;
    }
  }
  /** l and r go in and are overwritten by what comes out. */
  run(l, r) {
    this.spread(l, this.smear[0]); this.spread(r, this.smear[1]);
    const { lines, size, length, last, x, keep, damp, drift } = this, mask = size - 1; let at = this.at;
    this.time += BLOCK / this.rate; for (let j = 0; j < 16; j++) drift[j] = HALL.drift * (1 + 0.95 * Math.sin(2 * Math.PI * (0.23 + 0.037 * j) * this.time + 2.4 * j));
    for (let i = 0; i < BLOCK; i++) {
      for (let j = 0; j < 16; j++) {
        const base = j * size, d = length[j] + drift[j], whole = d | 0, a = lines[base + ((at - whole) & mask)], y = a + (d - whole) * (lines[base + ((at - whole - 1) & mask)] - a);
        x[j] = last[j] = keep[j] * y * (1 - damp[j]) + last[j] * damp[j];
      }
      // each gets some of every other: a Hadamard matrix, in four rounds of sums and differences
      for (let h = 8; h; h >>= 1) for (let a = 0; a < 16; a += 2 * h) for (let j = a; j < a + h; j++) { const u = x[j], v = x[j + h]; x[j] = u + v; x[j + h] = u - v; }
      const inL = l[i], inR = r[i]; let outL = 0, outR = 0;
      for (let j = 0; j < 16; j += 2) {
        if (j & 4) { outL -= last[j]; outR -= last[j + 1]; } else { outL += last[j]; outR += last[j + 1]; }
        lines[j * size + at] = 0.25 * x[j] + inL; lines[(j + 1) * size + at] = 0.25 * x[j + 1] + inR;
      }
      l[i] = HALL.gain * outL; r[i] = HALL.gain * outR; at = (at + 1) & mask;
    }
    this.at = at;
  }
}

export class Sound {
  constructor(rate) {
    this.rate = rate; this.beat = 1.3;   // how long a beat is now, s
    this.f = { glass: 0.5, bright: 0.5, soft: 0.5, wide: 0.5 }; this.life = 0; this.seed = 1;
    const buffer = () => new Float64Array(BLOCK), line = seconds => new Float32Array(1 << Math.ceil(Math.log2(seconds * rate)));
    this.mouth = buffer(); this.voice = buffer();
    this.main = [buffer(), buffer()]; this.toHall = [buffer(), buffer()]; this.toEcho = [buffer(), buffer()]; this.runs = [buffer(), buffer()];
    this.hall = new Hall(rate); this.hallHigh = [new Filter().set(110, 0.8, rate), new Filter().set(110, 0.8, rate)];
    this.tilt = { f: 3000, goal: 3000, filters: [new Filter(), new Filter()] };

    // breath: some seconds of noise, as much in every octave, without the lowest ones; all singers draw from it
    this.noise = new Float64Array(1 << 18); this.noiseAt = 0; let a = 0, b = 0, c = 0;       // P. Kellet's three filters for pink noise
    for (let i = 0; i < this.noise.length; i++) { const w = this.chance() * 2 - 1; a = 0.99765 * a + 0.099046 * w; b = 0.963 * b + 0.2965164 * w; c = 0.57 * c + 1.0526913 * w; this.noise[i] = 0.11 * (a + b + c + 0.1848 * w); }
    new Filter().set(500, 1.12, rate).high(this.noise);

    this.singers = VOICES.map((_, v) => ({
      left: Math.cos((PLACES[v] + 1) * Math.PI / 4), right: Math.sin((PLACES[v] + 1) * Math.PI / 4), midi: null,
      rings: MOUTHS[v % 4][0].map(([f, , wide]) => ({ filter: new Filter(), f, q: f / (1.7 * wide), g: 0, to: { f, q: f / (1.7 * wide), g: 0 } })), chest: new Filter().set(420, 1.12, rate),
      out: 0, sway: 0.35, breath: 0, to: { out: 0, sway: 0.35, breath: 0 }, turns: FOLDS.map((_, i) => (0.13 * v + 0.37 * i) % 1), beats: FOLDS.map(({ beats }) => beats + 0.09 * v),
      // the note it sings, and those that are still fading. wait, end: samples until it begins, until it is let go
      throats: Array.from({ length: 4 }, () => ({ on: false, f: 0, amp: 0, wait: 0, rise: 1, done: 0, end: Infinity, p: 0, q: 0 })),
    }));
    this.notes = Array.from({ length: NOTES }, () => ({ on: false, run: false, wait: 0, stay: 0, p: 0, q: 0, dp: 0, dq: 0, amp: 0, up: 0, rise: 0, fall: 0, index: 0, dull: 0, left: 0, right: 0 }));

    // echoes from side to side: a dotted eighth apart, 1 s at the slowest
    const apart = 0.75 * this.beat * rate;
    this.echo = { l: line(2), r: line(2), first: line(2), at: 0, apart, goal: apart, step: 0, jump: 0, back: 0.4, send: 0.3, loud: 1, to: { back: 0.4, send: 0.3, loud: 1 } };
    this.press = { level: 0, goal: 1, g: 1 }; this.hold = { g: 1, l: new Float64Array(256), r: new Float64Array(256), at: 0 };
  }
  chance() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0; return (this.seed >>> 0) / 2 ** 32; }

  /** What changes slowly, once a beat: f is the piece's form, s the score, beat how long it lasts, s. */
  shape(f, s, beat) {
    this.f = f; this.life = s.life; this.beat = beat;
    this.singers.forEach((c, v) => {
      const open = clamp(0.55 * f.vowel + 0.6 * s.glow[v] + 0.15 * s.breath[v] + (v < 4 ? 0.05 : -0.05)) * 2, k = Math.min(1, Math.floor(open)), a = MOUTHS[v % 4][k], b = MOUTHS[v % 4][k + 1];
      c.rings.forEach(({ to }, i) => {
        const x = mix(a[i][0], b[i][0], open - k), dB = mix(a[i][1], b[i][1], open - k), wide = mix(a[i][2], b[i][2], open - k);
        to.f = i ? x : Math.max(x, c.midi === null ? 0 : hz(c.midi));                         // never below the note itself
        to.q = to.f / (1.7 * wide); to.g = gain(dB + (i ? 10 * mix(0.2, 1, f.bright) : 0));   // 1.7: a choir's mouths differ
      });
      c.to.out = gain(LEVEL.choir) * ((0.42 + 0.22 * f.tide) * (v < 4 ? 0.7 + 0.45 * f.choirs : 1.15 - 0.45 * f.choirs) + 0.6 * s.glow[v]);
      c.to.sway = clamp(0.35 + 0.65 * s.glow[v]);
    });
    this.tilt.goal = 900 * 2 ** (2.6 * clamp(0.35 * f.bright + 0.65 * s.life));
    const e = this.echo, apart = 0.75 * beat * this.rate;
    // from beat to beat: that bends a note by 3 cents at most each time round. Somebody has moved the time line: they would swoop, so they are silent while it jumps
    if (Math.abs(apart - e.goal) > 0.002 * beat * this.rate) { e.jump = apart; e.step = 0; e.to.loud = 0; } else if (!e.jump) e.step = (apart - e.apart) / (beat * this.rate);
    e.goal = apart; e.to.send = 0.18 + 0.3 * f.echo + 0.15 * s.life; e.to.back = 0.28 + 0.25 * f.echo + 0.1 * s.life;
  }

  /** The choirs' next chord, at samples from now, the second choir a beat after the first; who has the same note holds it. */
  sing(parts, at, soon) {
    parts.forEach((midi, v) => {
      const c = this.singers[v], wait = at + (0.12 * (v % 4) + (v < 4 ? 0 : this.beat)) * this.rate; if (midi === c.midi) return;
      this.let(c, wait); c.midi = midi;
      const t = c.throats.find(t => !t.on) ?? c.throats.reduce((a, b) => b.amp < a.amp ? b : a);
      Object.assign(t, { on: true, f: hz(midi), amp: 0, wait, rise: (soon ? 1.6 : mix(2.5, 4, this.f.soft)) * this.rate, done: 0, end: Infinity, p: this.chance(), q: this.chance() });
    });
  }
  let(c, at) { for (const t of c.throats) if (t.on && t.end === Infinity) { if (t.wait > at) t.on = false; else t.end = at; } }      // it ends then, or never begins
  hush() { for (const c of this.singers) { this.let(c, 0); c.midi = null; } }
  /** What a voice's microphone hears, 0..1, as breath through its mouth. */
  air(v, x) { this.singers[v].to.breath = gain(LEVEL.breath) * x * x; }

  /** A bell or a note of a run, at samples from now. place: -1 left .. 1 right. now: a strike's own note. */
  note(n, at, place, now = false) {
    const { f } = this, pitch = hz(n.midi, 8 * (this.chance() - 0.5)), wait = at + n.late * this.rate;
    if (n.kind === 'bell') return this.strike(false, wait, pitch, n.vel, mix(0.25, 0.8, f.wide) * place,
      { dB: LEVEL.bells, ratio: 4 - 0.5 * f.glass, index: mix(0.25, 1.1, f.bright), bright: mix(0.12, 1.6, f.glass), attack: 0.004 + 0.09 * f.soft, ring: mix(3, 7, f.glass) });
    const { ratio, index, ring, dB } = RUNS[n.v];
    this.strike(true, wait, pitch, n.vel, place,
      { dB, ratio, index: index * mix(0.5, 1.5, 0.5 * f.bright + 0.5 * this.life) * (now ? 1.4 : 1), bright: ring * mix(0.1, 0.5, f.glass),
        attack: now ? 0.003 : 0.004 + 0.045 * f.soft, ring: ring * n.long * mix(2.5, 5, f.glass) * (now ? 1.3 : 1) });
  }
  /** dB; ratio and index of the sine that shakes the other; bright: how long its colour lasts, s; attack, s; ring: how long until it is 60 dB down, s. */
  strike(run, wait, f, vel, place, { dB, ratio, index, bright, attack, ring }) {
    const { rate } = this, turn = (clamp(place, -1, 1) + 1) * Math.PI / 4, n = this.notes.find(x => !x.on) ?? this.notes.reduce((a, b) => b.amp < a.amp && !b.rise ? b : a);
    const rise = Math.max(1, Math.round(attack * rate));
    Object.assign(n, { on: true, run, wait, stay: rise + ring * rate, p: 0, q: 0, dp: f / rate, dq: Math.min(0.5, f * ratio / rate), amp: 0, up: gain(dB) * vel / rise, rise, fall: Math.exp(-6.9 / (ring * rate)),
      index: index * vel / (2 * Math.PI), dull: Math.exp(-3 / (bright * rate)), left: Math.cos(turn), right: Math.sin(turn) });
  }

  /** The next BLOCK samples of two channels. loud, loud1: how loud all of it is, at their beginning and at their end. */
  render(L, R, loud = 1, loud1 = loud) {
    const { rate } = this, [mainL, mainR] = this.main, [hallL, hallR] = this.toHall, [echoL, echoR] = this.toEcho;
    mainL.fill(0); mainR.fill(0); echoL.fill(0); echoR.fill(0); this.runs[0].fill(0); this.runs[1].fill(0);

    const noise = this.noiseAt, slow = 1 - Math.exp(-BLOCK / rate / 0.4), k = 1 - Math.exp(-BLOCK / rate / 0.2); this.noiseAt = (noise + BLOCK) % this.noise.length;
    for (let v = 0; v < 8; v++) this.singer(this.singers[v], noise, slow, k);
    const choir = gain(TO_HALL.choir); for (let i = 0; i < BLOCK; i++) { hallL[i] = choir * mainL[i]; hallR[i] = choir * mainR[i]; }

    // the bells, and the runs through a filter that opens with what goes on
    for (let j = 0; j < NOTES; j++) {
      const s = this.notes[j]; if (!s.on) continue;
      const from = Math.min(BLOCK, Math.max(0, Math.ceil(s.wait))), to = s.run ? this.runs : this.toEcho; s.wait -= BLOCK; if (from === BLOCK) continue;
      ring(to[0], to[1], from, s); if ((s.stay -= BLOCK - from) <= 0) s.on = false;
    }
    const bells = gain(TO_HALL.bells), runs = gain(TO_HALL.runs), t = this.tilt, { voice, mouth } = this; t.f += (t.goal - t.f) * k;
    for (let i = 0; i < BLOCK; i++) { mainL[i] += echoL[i]; mainR[i] += echoR[i]; hallL[i] += bells * echoL[i]; hallR[i] += bells * echoR[i]; }
    voice.fill(0); mouth.fill(0); t.filters[0].set(t.f, 1.12, rate).low(this.runs[0], voice, 1); t.filters[1].set(t.f, 1.12, rate).low(this.runs[1], mouth, 1);
    for (let i = 0; i < BLOCK; i++) { const l = voice[i], r = mouth[i]; mainL[i] += l; mainR[i] += r; hallL[i] += runs * l; hallR[i] += runs * r; echoL[i] += l; echoR[i] += r; }

    this.echoes(slow);
    this.hallHigh[0].high(hallL); this.hallHigh[1].high(hallR); this.hall.run(hallL, hallR);
    const hall = gain(LEVEL.hall); for (let i = 0; i < BLOCK; i++) { mainL[i] += hall * hallL[i]; mainR[i] += hall * hallR[i]; }
    this.finish(L, R, loud, loud1);
  }

  /** One singer: two sawteeth for each note, and breath, through a mouth of four resonances and a chest. */
  singer(c, noise, slow, k) {
    const { rate, mouth, voice } = this, [mainL, mainR] = this.main; let sounds = false;
    c.out += (c.to.out - c.out) * slow; c.sway += (c.to.sway - c.sway) * slow; mouth.fill(0); voice.fill(0);
    for (let i = 0; i < 2; i++) c.turns[i] = (c.turns[i] + c.beats[i] * BLOCK / rate) % 1;
    const bend = 2 ** ((FOLDS[0].cents + 11 * c.sway * Math.sin(2 * Math.PI * c.turns[0])) / 1200) / rate, bend2 = 2 ** ((FOLDS[1].cents + 11 * c.sway * Math.sin(2 * Math.PI * c.turns[1])) / 1200) / rate;
    for (let j = 0; j < 4; j++) {
      const t = c.throats[j]; if (!t.on) continue;
      const from = Math.min(BLOCK, Math.max(0, Math.ceil(t.wait))), held = t.end > 0, a = t.amp; t.wait -= BLOCK; t.end -= BLOCK; if (from === BLOCK) continue;
      if (held) { t.done = Math.min(t.rise, t.done + BLOCK - from); t.amp = 0.5 * Math.sin(Math.PI / 2 * t.done / t.rise); } else { t.amp *= Math.exp(-BLOCK / rate); if (t.amp < 1e-3) { t.on = false; t.amp = 0; } }
      fold(mouth, from, t, t.f * bend, t.f * bend2, FOLDS[1].level, 0.85 * a, 0.85 * (t.amp - a) / (BLOCK - from)); sounds = true;      // 0.85: a browser's sawtooth
    }
    const b = c.breath; c.breath += (c.to.breath - b) * (1 - Math.exp(-BLOCK / rate / 0.05));
    if (c.breath > 1e-5) { const { noise: air } = this, d = (c.breath - b) / BLOCK; for (let i = 0; i < BLOCK; i++) mouth[i] += air[noise + i] * (b + d * i); sounds = true; }
    for (let j = 0; j < 4; j++) { const r = c.rings[j]; r.f += (r.to.f - r.f) * k; r.q += (r.to.q - r.q) * k; r.g += (r.to.g - r.g) * k; if (sounds) r.filter.set(r.f, r.q, rate).band(mouth, voice, r.g); }
    if (!sounds) return;
    c.chest.low(mouth, voice, 0.16);
    const l = c.out * c.left, r = c.out * c.right; for (let i = 0; i < BLOCK; i++) { mainL[i] += l * voice[i]; mainR[i] += r * voice[i]; }
  }

  echoes(slow) {                         // left, then right, then left
    const [mainL, mainR] = this.main, [hallL, hallR] = this.toHall, [inL, inR] = this.toEcho, e = this.echo, { l, r, first, back, send, step } = e, mask = l.length - 1, main = gain(LEVEL.echo), hall = gain(TO_HALL.echo);
    const was = e.loud; let { at, apart } = e, loud = was; e.back += (e.to.back - back) * slow; e.send += (e.to.send - send) * slow;
    e.loud += (e.to.loud - was) * (1 - Math.exp(-BLOCK / this.rate / (e.to.loud ? 0.5 : 0.01))); const d = (e.loud - was) / BLOCK;
    for (let i = 0; i < BLOCK; i++) {
      const whole = apart | 0, part = apart - whole, a = (at - whole) & mask, b = (a - 1) & mask, x = l[a] + part * (l[b] - l[a]), y = r[a] + part * (r[b] - r[a]), z = first[a] + part * (first[b] - first[a]);
      l[at] = send * inL[i] + back * y; first[at] = send * inR[i]; r[at] = z + back * x;
      const u = loud * x, v = loud * y; mainL[i] += main * u; mainR[i] += main * v; hallL[i] += hall * u; hallR[i] += hall * v;
      at = (at + 1) & mask; apart += step; loud += d;
    }
    if (step > 0 ? apart >= e.goal : apart <= e.goal) e.step = 0;
    if (e.jump && e.loud < 0.003) { apart = e.jump; e.jump = 0; e.to.loud = 1; }
    e.at = at; e.apart = apart;
  }

  /** The way out: what is loud is pressed together, what is louder still held back, and nothing gets past 0.98 of full scale. */
  finish(L, R, loud, loud1) {
    const [mainL, mainR] = this.main, { press: p, hold: m } = this, each = s => 1 - Math.exp(-1 / (s * this.rate)), up = each(0.03), down = each(0.4), fast = each(0.0006), slow = each(0.08), d = (loud1 - loud) / BLOCK;
    let { level, goal, g } = p, { g: h, at } = m;
    for (let i = 0; i < BLOCK; i++) {
      const a = Math.max(Math.abs(mainL[i]), Math.abs(mainR[i])); level += (a - level) * (a > level ? up : down);
      if (!(i & 15)) { const x = 20 * Math.log10(level + 1e-9) - PRESS.from; goal = gain(PRESS.gain - (x < -6 ? 0 : x > 6 ? PRESS.less * x : PRESS.less * (x + 6) ** 2 / 24)); }
      g += (goal - g) * 0.06;
      const l = mainL[i] * g, r = mainR[i] * g, top = Math.max(Math.abs(l), Math.abs(r)) * loud, want = top > 0.8 ? 0.8 / top : 1, j = (at + 256 - AHEAD) & 255; h += (want - h) * (want < h ? fast : slow);
      m.l[at] = l; m.r[at] = r; at = (at + 1) & 255; L[i] = edge(m.l[j] * h * loud); R[i] = edge(m.r[j] * h * loud); loud += d;
    }
    p.level = level; p.goal = goal; p.g = g; m.g = h; m.at = at;
  }
}
const edge = x => { const a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); };
