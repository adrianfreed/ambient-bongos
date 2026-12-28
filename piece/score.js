/* score.js: the piece as notes: from the strikes and the microphones' levels, which notes when. sound.js gives it its sound.
   Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE.

   At rest two choirs of four sing slow chords, and six bells each come round after a time of their own. The bongos that are there, however
   many, share those eight voices: with four sets each drum has one of its own, with a single set each has four, and the harder it is played
   the more of them join in. Striking a drum brings in a run of notes: up from its front half, down from its back half, up and down with
   energy on both. The harmony is at home in D major; left drums pull it to B minor, the relative minor, and right ones back. Strikes, and
   what a set's microphone hears, make its voices fuller, wider and brighter, and that fades by itself. The tempo rises and falls once in
   the 15 minutes.

   PARAMETERS, each with its basis. CHOSEN: a first choice, to be judged by ear. */

// 15 minutes at 56 beats are 840 beats, 3360 sixteenths = 2^5 x 3 x 5 x 7. Every cycle below divides that, so all come round together
// after 15:00 and no sooner. Lengths given in seconds or minutes for a number of sixteenths are those at 56.
const BPM = 56, MEAN_S = 60 / BPM / 4;
export const STEPS = 15 * BPM * 4, LOOP_S = 15 * 60;
/* The tempo: 45 beats a minute where the loop begins and ends, 75 halfway, and at most 8 of them up or down in a minute. What goes
   down and up evenly, as a cosine, is how long a sixteenth lasts, and so all of them together last 15:00 whatever SWELL is. CHOSEN */
const SWELL = 0.25;                // 56 / 1.25 = 45, 56 / 0.75 = 75
/** How long step t lasts, s. */
export const lasts = t => MEAN_S * (1 + SWELL * Math.cos(2 * Math.PI * (t + 0.5) / STEPS));
/** When it begins, s from the start of the loop: all the steps before it, added up. */
export const begins = t => MEAN_S * (t + SWELL * Math.sin(2 * Math.PI * t / STEPS) / (2 * Math.sin(Math.PI / STEPS)));
/** The first step that begins at s seconds of the loop, or later. */
export const stepAt = s => { let t = 0; while (t < STEPS - 1 && begins(t) < s) t++; return t; };

/* The kinds of voice. lies: where one mostly sings (Wikipedia, "Vocal range", the operatic voice types); reach: how far it goes (the
   typical range in the voice's own article, the operatic one where it gives two). Both read 2026-12-28. MIDI numbers, 60 = C4. */
const KINDS = [
  { name: 'Bass', lies: [43, 60], reach: [40, 64] },               // G2-C4, E2-E4
  { name: 'Baritone', lies: [47, 65], reach: [43, 67] },           // B2-F4, G2-G4
  { name: 'Tenor', lies: [50, 69], reach: [46, 72] },              // D3-A4, Bb2-C5
  { name: 'Mezzo', lies: [57, 79], reach: [57, 81] },              // A3-G5, A3-A5
];
/* The eight voices, two of each kind. The first of a kind sits at the top of where it lies, the second at the bottom: rest is an octave
   there, and with all its energy it is full, the first out to the top of its reach and the second to the bottom. CHOSEN: that split. */
export const VOICES = Array.from({ length: 8 }, (_, d) => {
  const { name, lies: [a, b], reach: [lo, hi] } = KINDS[d % 4];
  return d < 4 ? { name: name + ' 1', rest: [b - 12, b], full: [a, hi] } : { name: name + ' 2', rest: [a, a + 12], full: [lo, b] };
});
/** Who has which voices with n sets there: for each drum, from the left, its voices, in the order in which they join in. With four sets each
    drum has one. With fewer, a voice whose own drum is missing goes to the drum that has the other of its kind; a single set has the low ones
    on its left drum and the high ones on its right. From the fifth set on they come round again, two drums to a voice. CHOSEN */
export const deal = n => Array.from({ length: 2 * n }, (_, d) => d > 7 ? [d % 8] : [...VOICES.keys()].filter(v => d === (n === 1 ? v >> 1 & 1 : v < 2 * n ? v : v % 4)));

const MIC = [12, 129];           // just above the quiet, and the loudest of 89 strikes (recordings/summary.txt)
const HIT = 0.08;                // what a strike adds to its voice's energy, of what is missing to 1, however soft. CHOSEN, like all down to LEAN
const HEARD = 0.22;              // and as much more at most, when its set's microphone hears it at MIC[1]
// from so long before it to so long after: of the 28 strikes by themselves in that summary, 22 were loudest from 8 ms before to 16 ms after
const BEFORE_S = 0.02, HEARD_S = 0.08;
const HOLD_S = 13, QUICK_S = 1.4;       // how a strike's energy fades, and what follows it at once
const BREATH_S = 9, LIFE_S = 28, LEAN_S = 40;    // the same for sound, for all of it together, and for minor and major
const LEAN = 0.16;               // how far one strike leans the harmony, of what is missing: four in a row go half the way
const AWAKE = 0.1;               // the energy from which on another of a drum's voices joins in. CHOSEN

/* The harmony: the seven notes of D major and no others, whoever plays what: D major and B minor share them. A minor third that moved up to
   the major one, or down, would clash with itself in the hall, where every note rings on for seconds. Adrian Freed's choice.
   The six plain chords of these notes. colours: what else is sung with them, semitones above the root. side: which of the two homes a chord
   belongs to, 1 D major .. -1 B minor; G and A lead to both. CHOSEN: the sides */
const CHORDS = [
  { root: 2, minor: false, colours: [2, 11, 9], side: 1 }, { root: 7, minor: false, colours: [2, 11, 9], side: 0.1 }, { root: 9, minor: false, colours: [2, 9], side: 0.3 },
  { root: 4, minor: true, colours: [2, 10, 5], side: -0.4 }, { root: 6, minor: true, colours: [10, 5], side: -0.6 }, { root: 11, minor: true, colours: [2, 10, 5], side: -1 }];
const REST = 0.4;                // with nobody playing: this far to the side of D major. CHOSEN
export const NOTE = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const PHRASE = [48, 56, 40, 64, 48, 40, 40];     // how long each chord of a phrase lasts, in sixteenths: 90 s, ten to a loop. CHOSEN
const STARTS = PHRASE.map((_, i) => PHRASE.slice(0, i).reduce((a, b) => a + b, 0)), PHRASE_LEN = PHRASE.reduce((a, b) => a + b, 0);
/* Six bells. every: sixteenths until it comes round again, 22 to 45 s; their lowest common multiple is STEPS. at: where in that. from: the
   octave above this note is its own. notes: [when, which note of the chord, from below]. CHOSEN but for the lengths. */
const BELLS = [
  { every: 84, at: 10, from: 54, notes: [[0, 2]] }, { every: 105, at: 37, from: 62, notes: [[0, 3], [5, 1]] },
  { every: 120, at: 61, from: 50, notes: [[0, 1]] }, { every: 140, at: 23, from: 74, notes: [[0, 1], [3, 2], [8, 0]] },
  { every: 160, at: 90, from: 46, notes: [[0, 0]] }, { every: 168, at: 118, from: 66, notes: [[0, 3], [4, 2]] }];

// How many sixteenths each voice's rhythm is long, one after the other, SECTION steps (75 s) each; the voices change an eighth of that apart
const CYCLES = [[16, 12, 16, 14], [10, 12, 14, 12], [14, 15, 12, 10], [15, 16, 20, 14], [12, 16, 10, 16], [14, 10, 15, 16], [16, 14, 10, 12], [20, 14, 12, 15]], SECTION = 280;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, x) => a + (b - a) * x, pc = n => ((n % 12) + 12) % 12;
/** Chance that is the same in every loop: a number from 0 to 1 for a step and a use. */
export function chance(k, use) {
  let h = Math.imul(k + 1, 0x9E3779B1) ^ Math.imul(use + 1, 0x85EBCA77);
  h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D); h = Math.imul(h ^ h >>> 12, 0x297A2D39);
  return ((h ^ h >>> 15) >>> 0) / 2 ** 32;
}
const wave = (t, n, at) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (n * t / STEPS + at));     // n times round in a loop

/** What changes by itself over the 15 minutes, each 0..1: slow waves that all end a loop where they began it. CHOSEN */
export function form(t) {
  return {
    bright: 0.6 * wave(t, 2, 0.02) + 0.4 * wave(t, 5, 0.4),      // how much of the high partials
    vowel: 0.55 * wave(t, 3, 0.75) + 0.45 * wave(t, 7, 0.1),     // oo .. ah
    glass: 0.6 * wave(t, 1, 0.7) + 0.4 * wave(t, 4, 0.2),        // bells and runs from wood to glass
    soft: 0.7 * wave(t, 2, 0.45) + 0.3 * wave(t, 11, 0),         // how gently a note begins
    choirs: wave(t, 15, 0.1),                                    // the first choir louder, then the second, once a minute
    wide: wave(t, 3, 0.3), echo: wave(t, 5, 0.8), lush: 0.5 * wave(t, 1, 0.2) + 0.5 * wave(t, 6, 0.6),
    swing: wave(t, 1, 0.9) * wave(t, 3, 0.1),                    // how late every other sixteenth is
    sway: 2 * wave(t, 4, 0.5) - 1,                               // -1..1: B minor against D major, with nobody playing
    tide: wave(t, 10, 0.75),                                     // loudness, once a phrase
  };
}

/** The notes a voice covers with energy e, lowest and highest. */
export function band(v, e) {
  const { rest, full } = VOICES[v];
  return [0, 1].map(i => Math.round(mix(rest[i], full[i], clamp(e))));
}
const ladder = (tones, [lo, hi]) => { const l = []; for (let n = lo; n <= hi; n++) if (tones.includes(pc(n))) l.push(n); return l; };

/** A voice's rhythm at step t: the step in its cycle, and for each step of the cycle how dense it must be to sound. The order goes round
    by the golden ratio, so that each new note falls in one of the widest gaps: it fills in without ever becoming another rhythm. */
export function rhythm(v, t) {
  const at = (t + v * SECTION / 8) % STEPS, k = Math.floor(at / SECTION), len = CYCLES[v][k % 4], rank = Array(len).fill(-1);
  let x = chance(k, 30 + v);
  for (let j = 0; j < len;) { const s = Math.floor(x * len); if (rank[s] < 0) rank[s] = j++ / len; x = (x + 0.6180339887) % 1; }
  return { at: at % SECTION % len, round: k * 100 + Math.floor(at % SECTION / len), rank };
}

function lead(chord, from, seats) {     // a choir's next chord: every voice to a near note, the third always there, the root in the bass if it can be
  const c = seats.map(s => ladder(chord.sung, s)); let best = null, least = Infinity;
  for (const a of c[0]) for (const b of c[1]) for (const d of c[2]) for (const e of c[3]) {
    const p = [a, b, d, e], has = new Set(p.map(pc));
    let cost = p.reduce((s, n, i) => s + Math.abs(n - from[i]) * (i ? 1 : 0.4), 0) + (4 - has.size) * 4 + (has.has(chord.third) ? 0 : 20);
    cost += pc(a) === chord.root ? 0 : pc(a) === pc(chord.root + 7) ? 3 : 7;
    for (let i = 1; i < 4; i++) { const gap = p[i] - p[i - 1]; cost += gap < (p[i - 1] < 50 ? 5 : 3) ? 9 + 3 * Math.max(0, -gap) : gap > 12 ? gap - 12 : 0; }     // low notes want room
    if (cost < least) { least = cost; best = p; }
  }
  return best;
}

const eight = x => Array(8).fill(x);
export class Score {
  constructor(sets = [0]) {
    this.t = 0;                          // the step to come
    this.lineUp(sets);
    // one of each for every voice, 0..1:
    this.front = eight(0); this.back = eight(0);     // the energy of the strikes on its drum's front half, and on the back one
    this.quick = eight(0);               // both, soon gone
    this.air = eight(0); this.breath = eight(0);     // what its set's microphone hears now, and has heard
    this.glow = eight(0);                // all that, and some of its neighbours': how loud and open the voice is in the choir
    this.runs = eight(null);             // its run
    this.life = 0;                       // all of it together
    this.lean = 0;                       // what the drums pull to, -1 B minor .. 1 D major
    this.heard = new Map();              // each set's last strikes, while its microphone tells how loud they were
    this.lately = new Map();             // the loudest each set's microphone heard just now: a strike's sound can come before the strike
    this.chord = null; this.parts = null; this.since = 0; this.leant = 0;
  }
  /** Where the harmony is being pulled, -1 B minor .. 1 D major. */
  get pull() { return clamp(REST + 1.4 * this.lean, -1, 1); }
  energy(v) { return 1 - (1 - this.front[v]) * (1 - this.back[v]); }

  /** The sets that are there, by their sockets, from left to right. When one comes or goes, each voice keeps what it has and goes on. */
  lineUp(sets) { this.sets = sets; this.drums = deal(sets.length).map(voices => ({ voices, now: voices[0] })); }
  /** Energy for a drum: what its first voice is too full to take goes on to the next one. */
  give({ voices }, front, h) {
    const e = front ? this.front : this.back;
    for (const v of voices) {
      const more = (1 - e[v]) * h; e[v] += more; this.quick[v] += (1 - this.quick[v]) * Math.min(1, 2.2 * h); h -= more;
    }
  }
  /** Which of a drum's voices answers a strike: the same one until its run has come to an end, then the next that is awake. */
  answers(drum) {
    const awake = drum.voices.filter((v, i) => !i || this.energy(v) > AWAKE), at = awake.indexOf(drum.now);
    if (at >= 0 && !this.runs[drum.now]?.over) return drum.now;
    drum.now = awake[(at + 1) % awake.length]; if (this.runs[drum.now]) this.runs[drum.now].over = false;
    return drum.now;
  }
  /** A strike: the set by its socket, the half in /btn's order (0 left far, 1 left near, 2 right far, 3 right near), and when, s. Gives the note that
      answers at once: a step further in the run that is going, or a new run's first, from the bottom for the front and from the top for the back. */
  hit(set, half, now) {
    const right = half > 1 ? 1 : 0, drum = this.drums[2 * this.sets.indexOf(set) + right], front = half % 2 === 1;
    if (!drum) return null;              // no such set there
    const { x, at } = this.lately.get(set) ?? {}, most = now - at < BEFORE_S ? x : 0;
    this.give(drum, front, HIT); if (most) this.give(drum, front, HEARD * most);
    this.lean += ((right ? 1 : -1) - this.lean) * LEAN;
    this.heard.set(set, [...(this.heard.get(set) ?? []).filter(h => now < h.until), { drum, front, until: now + HEARD_S, most }]);
    if (!this.chord) return null;
    const v = this.answers(drum);
    if (this.runs[v]) this.next(v); else { const l = this.ladder(v); this.runs[v] = { midi: front ? l[0] : l.at(-1), up: front, rest: 0, over: false }; }
    return { kind: 'run', v, midi: this.runs[v].midi, vel: 0.45 + 0.35 * this.energy(v), long: 2 * lasts(this.t), late: 0 };
  }
  /** A set's microphone, 0..255. What it hears about the time of a strike tells how loud that was; of two at once, each was that loud. */
  mic(set, level, now) {
    const x = Math.sqrt(clamp((level - MIC[0]) / (MIC[1] - MIC[0]))), i = 2 * this.sets.indexOf(set);
    if (i < 0) return;
    const l = this.lately.get(set); if (!l || x >= l.x || now - l.at >= BEFORE_S) this.lately.set(set, { x, at: now });
    for (const v of [...this.drums[i].voices, ...this.drums[i + 1].voices]) this.air[v] = x > this.air[v] ? x : this.air[v] + (x - this.air[v]) * 0.06;       // at 125 a second: down in 0.13 s
    for (const h of this.heard.get(set) ?? []) if (now < h.until && x > h.most) { this.give(h.drum, h.front, HEARD * (x - h.most)); h.most = x; }
  }

  /** Which way a voice's run goes: up when its drum's front has the energy, down when the back has, both when both have. */
  way(v) {
    const share = this.front[v] / (this.front[v] + this.back[v] || 1);
    return share > 0.72 ? 'up' : share < 0.28 ? 'down' : 'both';                              // CHOSEN
  }
  ladder(v) { return ladder(this.chord.run, band(v, this.energy(v))); }
  next(v) {                              // one note on; at the end round again, or back the way it came
    const r = this.runs[v], l = this.ladder(v), way = this.way(v), on = () => r.up ? l.findIndex(n => n > r.midi) : l.findLastIndex(n => n < r.midi);
    if (way !== 'both') r.up = way === 'up';
    let i = on();
    if (i < 0) {
      r.over = true;
      if (way === 'both') { r.up = !r.up; i = Math.max(0, on()); } else i = r.up ? 0 : l.length - 1;
      r.rest = Math.floor(4 * (1 - this.energy(v)) * chance(this.t, 80 + v));                 // it takes a breath, a shorter one the more is going on
    }
    r.midi = l[i];
  }

  fade(s) {
    const k = over => Math.exp(-s / over), to = (x, goal, up, down) => goal + (x - goal) * k(goal > x ? up : down);
    for (let v = 0; v < 8; v++) {
      this.front[v] *= k(HOLD_S); this.back[v] *= k(HOLD_S); this.quick[v] *= k(QUICK_S);
      this.breath[v] = to(this.breath[v], this.air[v], 0.5, BREATH_S); this.air[v] *= 0.8;    // a microphone that is gone falls silent
    }
    this.lean *= k(LEAN_S);
    const e = VOICES.map((_, v) => this.energy(v));
    // its neighbour in the choir, and the same kind of voice in the other one, sound along
    this.glow = this.glow.map((g, v) => to(g, clamp(0.75 * e[v] + 0.15 * e[v ^ 1] + 0.2 * e[(v + 4) % 8] + 0.3 * this.breath[v]), 0.6, 5));
    this.life = to(this.life, 1 - e.reduce((a, x, v) => a * (1 - 0.55 * x) * (1 - 0.12 * this.breath[v]), 1), 2.5, LIFE_S);
  }

  change(t, f) {                         // the next chord
    const first = t === 0 || !this.chord, was = first ? null : this.chord, lean = clamp(this.pull + 0.25 * f.sway, -1, 1), at = t % PHRASE_LEN;
    const home = this.home = lean < 0 ? CHORDS[5] : CHORDS[0], called = at === 0 || !STARTS.includes(at);     // home where a phrase begins, and when a player asks for it
    const all = CHORDS.map(d => {
      const { root, minor } = d, three = [root, pc(root + (minor ? 3 : 4)), pc(root + 7)], common = was ? three.filter(n => was.three.includes(n)).length : 2;
      const pull = d === home ? called ? 6 : 1.5 : at === STARTS.at(-1) && root === 9 ? 3 : 1;                 // the last chord of a phrase likes to be A, which leads to both
      return { root, third: three[1], three, minor, colours: d.colours.map(c => pc(root + c)), odds: Math.exp(1.9 * d.side * lean) * [0.25, 0.7, 1, 0.12][common] * pull };
    });
    let u = chance(t, 1) * all.reduce((a, c) => a + c.odds, 0), c = all.find(x => (u -= x.odds) < 0) || all[0];
    c.sung = [...c.three, ...c.colours.slice(0, f.lush + 0.6 * this.life > 0.55 ? 2 : 1)];
    c.run = [...c.three, c.colours[f.lush > 0.5 ? 1 : 0]];
    c.name = NOTE[c.root] + (c.minor ? ' minor' : ' major');
    const from = first ? VOICES.map(({ rest: [a, b] }) => (a + b) / 2) : this.parts, seats = VOICES.map(x => x.rest);
    this.parts = [0, 4].flatMap(i => lead(c, from.slice(i, i + 4), seats.slice(i, i + 4))); this.chord = c; this.since = 0; this.leant = this.lean;
    return this.parts;
  }

  /** The next sixteenth: how long it lasts, s, its notes, the choirs' chord when it changes (a note for each voice), and the form. */
  step() {
    const t = this.t, s = lasts(t), notes = []; let choir = null; const f = form(t);
    this.fade(s); this.since++;
    const due = STARTS.includes(t % PHRASE_LEN) && (this.since >= 12 || t === 0);
    // the harmony answers a player within a few beats, not only at its own next change
    if (!this.chord || due || (t % 8 === 0 && this.since >= 16 && Math.abs(this.lean - this.leant) > 0.2)) choir = this.change(t, f);
    BELLS.forEach((b, i) => {
      const p = (t + STEPS - b.at) % b.every, l = ladder(this.chord.run, [b.from, b.from + 12]), again = Math.floor(b.every / 2);
      const n = b.notes.find(([when]) => p === when) || (this.life > 0.2 + 0.09 * i && p === again ? b.notes[0] : null);     // livelier: twice as often
      if (n) notes.push({ kind: 'bell', v: i, midi: l[n[1] % l.length], vel: 0.3 + 0.2 * chance(t, 3 + i) + 0.25 * this.life, long: 8 * s, late: 0.05 * chance(t, 9 + i) });
    });
    const sum = VOICES.reduce((a, _, v) => a + this.energy(v), 0);
    for (let v = 0; v < 8; v++) {
      const r = this.runs[v], all = this.energy(v), e = Math.max(all, 0.85 * this.quick[v]);
      if (!r) continue;
      if (all < 0.04) { this.runs[v] = null; continue; }
      const { at, round, rank } = rhythm(v, t), dense = clamp((0.06 + 0.3 * e + 0.5 * e * e + 0.15 * this.breath[v] + 0.12 * (chance(round, 50 + v) - 0.5)) / (1 + 0.12 * (sum - all)), 0, 0.97);     // the more there are, the more each leaves to the others
      if (rank[at] >= dense) continue;
      if (r.rest > 0) { r.rest--; continue; }
      const late = (t % 2) * 0.14 * f.swing * s + 0.02 * chance(t, 60 + v), [lo, hi] = band(v, all);
      const say = (vel, late) => { this.next(v); notes.push({ kind: 'run', v, midi: r.midi, vel: clamp(vel + 0.14 * ((r.midi - lo) / (hi - lo || 1) - 0.5)), long: s * (2.2 - dense), late }); };
      say(0.2 + 0.42 * e + 0.12 * (1 - rank[at]), late);
      if (dense > 0.7 && chance(t, 70 + v) < 1.8 * (dense - 0.7)) say(0.14 + 0.36 * e, late + s / 2);
    }
    this.t = (t + 1) % STEPS;
    return { t, s, f, notes, choir };
  }
}
