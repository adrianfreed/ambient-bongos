/* The piece as notes: ../../piece/score.js in C, function for function, and there is why. Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#include "fastmath.h"
#include "piece.h"
#include "plat.h"

score_t score;
#define MEAN_S (60.0f / 56.0f / 4.0f)
#define SWELL 0.25f
#define S(s) ((uint64_t)((s) * RATE + 0.5))             /* samples */

static const uint8_t REST[VOICES][2] = {{48, 60}, {53, 65}, {57, 69}, {67, 79}, {43, 55}, {47, 59}, {50, 62}, {57, 69}};
static const uint8_t FULL[VOICES][2] = {{43, 64}, {47, 67}, {50, 72}, {57, 81}, {40, 60}, {43, 65}, {46, 69}, {57, 79}};
#define MIC_LO 12.0f
#define MIC_HI 129.0f
#define HIT 0.08f
#define HEARD 0.22f
#define BEFORE S(0.02)
#define HEARD_FOR S(0.08)
#define HOLD_S 13.0f
#define QUICK_S 1.4f
#define BREATH_S 9.0f
#define LIFE_S 28.0f
#define LEAN_S 40.0f
#define LEAN 0.16f
#define AWAKE 0.1f
#define HOME 0.4f                                       /* score.js, REST */

static const struct { uint8_t root, minor, colours[3]; float side; } CHORDS[6] = {
    {2, 0, {2, 11, 9}, 1.0f}, {7, 0, {2, 11, 9}, 0.1f}, {9, 0, {2, 9, 9}, 0.3f}, {4, 1, {2, 10, 5}, -0.4f}, {6, 1, {10, 5, 5}, -0.6f}, {11, 1, {2, 10, 5}, -1.0f}};
const char *const CHORD_NAME[6] = {"D MAJOR", "G MAJOR", "A MAJOR", "E MINOR", "F# MINOR", "B MINOR"};
static const int16_t STARTS[7] = {0, 48, 104, 144, 208, 256, 296};
#define PHRASE 336
static const struct { uint8_t every, at, from, n, notes[3][2]; } BELLS[6] = {
    {84, 10, 54, 1, {{0, 2}}}, {105, 37, 62, 2, {{0, 3}, {5, 1}}}, {120, 61, 50, 1, {{0, 1}}}, {140, 23, 74, 3, {{0, 1}, {3, 2}, {8, 0}}}, {160, 90, 46, 1, {{0, 0}}}, {168, 118, 66, 2, {{0, 3}, {4, 2}}}};
static const uint8_t CYCLES[VOICES][4] = {{16, 12, 16, 14}, {10, 12, 14, 12}, {14, 15, 12, 10}, {15, 16, 20, 14}, {12, 16, 10, 16}, {14, 10, 15, 16}, {16, 14, 10, 12}, {20, 14, 12, 15}};
#define SECTION 280

/* what only this file needs to remember */
typedef struct { uint8_t voices[VOICES / 2], n, now; } drum_t;
typedef struct { uint8_t drum, front; uint64_t until; float most; } heard_t;
static struct {
    drum_t drums[2 * SETS];
    heard_t heard[SETS][8];                             /* each socket's last strikes: no more than eight fall into HEARD_FOR (until = 0: none) */
    struct { float x; uint64_t at; uint8_t is; } lately[SETS];
    uint32_t sung, run, three;                          /* the chord's notes, a bit for each of the twelve */
    uint8_t third, root, home;
    float leant;
} in;

static float unit(float x) { return fm_clampf(x, 0.0f, 1.0f); }
static float mix(float a, float b, float x) { return a + (b - a) * x; }
static uint32_t pc(uint32_t n) { return n % 12u; }
static float chance(uint32_t k, uint32_t use)
{
    uint32_t h = (k + 1u) * 0x9E3779B1u ^ (use + 1u) * 0x85EBCA77u;
    h = (h ^ h >> 15) * 0x2C1B3C6Du;
    h = (h ^ h >> 12) * 0x297A2D39u;
    return (float)(h ^ h >> 15) * (1.0f / 4294967296.0f);
}
static float turn(int32_t t, int32_t n, float at) { return fm_sin_turns((float)(n * t % STEPS) / STEPS + at); }
static float wave(int32_t t, int32_t n, float at) { return 0.5f + 0.5f * turn(t, n, at); }
static float lasts(int32_t t) { return MEAN_S * (1.0f + SWELL * fm_sin_turns(((float)t + 0.5f) / STEPS + 0.25f)); }
float score_begins(int32_t t) { return MEAN_S * ((float)t + SWELL * fm_sin_turns((float)t / STEPS) * (0.5f * STEPS / FM_PI)); }   /* of so small an angle the sine is the angle */
int32_t score_step_at(float s)
{
    int32_t lo = 0, hi = STEPS - 1;
    while (lo < hi) {
        const int32_t t = (lo + hi) / 2;
        if (score_begins(t) < s) lo = t + 1; else hi = t;
    }
    return lo;
}
static void form(int32_t t, form_t *f)
{
    f->bright = 0.6f * wave(t, 2, 0.02f) + 0.4f * wave(t, 5, 0.4f);
    f->vowel = 0.55f * wave(t, 3, 0.75f) + 0.45f * wave(t, 7, 0.1f);
    f->glass = 0.6f * wave(t, 1, 0.7f) + 0.4f * wave(t, 4, 0.2f);
    f->soft = 0.7f * wave(t, 2, 0.45f) + 0.3f * wave(t, 11, 0.0f);
    f->choirs = wave(t, 15, 0.1f);
    f->wide = wave(t, 3, 0.3f);
    f->echo = wave(t, 5, 0.8f);
    f->lush = 0.5f * wave(t, 1, 0.2f) + 0.5f * wave(t, 6, 0.6f);
    f->swing = wave(t, 1, 0.9f) * wave(t, 3, 0.1f);
    f->sway = 2.0f * wave(t, 4, 0.5f) - 1.0f;
    f->tide = wave(t, 10, 0.75f);
}

/* ---- the notes a voice may have ---- */
static void band(uint32_t v, float e, int32_t b[2])
{
    uint32_t i;
    for (i = 0; i < 2u; i++)
        b[i] = (int32_t)(mix((float)REST[v][i], (float)FULL[v][i], unit(e)) + 0.5f);
}
typedef struct { uint8_t note[16]; int32_t n; } ladder_t;   /* two octaves of at most five notes each: 11 at most */
static void ladder(uint32_t tones, int32_t lo, int32_t hi, ladder_t *l)
{
    int32_t n;
    l->n = 0;
    for (n = lo; n <= hi; n++)
        if (tones >> pc((uint32_t)n) & 1u)
            l->note[l->n++] = (uint8_t)n;
}
static float energy(uint32_t v) { return 1.0f - (1.0f - score.front[v]) * (1.0f - score.back[v]); }

/* the rhythm of voice v at step t: whether its place in it sounds at this density, and how early it came to */
static uint32_t rhythm(uint32_t v, int32_t t, float *rank)   /* returns the round */
{
    const uint32_t at = ((uint32_t)t + v * SECTION / 8u) % STEPS, k = at / SECTION, len = CYCLES[v][k % 4u], want = at % SECTION % len;
    uint32_t x, h, j, s, taken = 0;
    h = (k + 1u) * 0x9E3779B1u ^ (30u + v + 1u) * 0x85EBCA77u;   /* chance(k, 30 + v), whole */
    h = (h ^ h >> 15) * 0x2C1B3C6Du;
    h = (h ^ h >> 12) * 0x297A2D39u;
    x = h ^ h >> 15;
    for (j = 0; j < len;) {
        s = ((x >> 16) * len + ((x & 0xFFFFu) * len >> 16)) >> 16;
        if (!(taken >> s & 1u)) {
            taken |= 1u << s;
            if (s == want) {
                *rank = (float)j / (float)len;
                break;
            }
            j++;
        }
        x += 2654435769u;                               /* the golden ratio, as a part of 2^32 */
    }
    return k * 100u + at % SECTION / len;
}

/* ---- who is there ---- */
void score_line_up(uint32_t bits)
{
    uint32_t i, v, n = 0, d;
    for (i = 0; i < SETS; i++)
        if (bits >> i & 1u)
            score.set[n++] = (uint8_t)i;
    if (!n)
        score.set[n++] = 0;
    score.sets = (uint8_t)n;
    memset(in.drums, 0, sizeof in.drums);
    for (v = 0; v < VOICES; v++) {
        d = n == 1u ? v >> 1 & 1u : v < 2u * n ? v : v % 4u;
        in.drums[d].voices[in.drums[d].n++] = (uint8_t)v;
    }
    for (d = 0; d < 2u * n; d++)
        in.drums[d].now = in.drums[d].voices[0];
}
static int32_t seat(uint32_t set)                       /* where it stands, from the left; -1 not there */
{
    int32_t i;
    for (i = 0; i < score.sets; i++)
        if (score.set[i] == set)
            return i;
    return -1;
}
float score_place(uint32_t v)
{
    static const float BESIDE[4] = {0.0f, 0.2f, -0.2f, 0.1f};
    const uint32_t n = 2u * score.sets;
    uint32_t d, i;
    for (d = 0; d < n; d++)
        for (i = 0; i < in.drums[d].n; i++)
            if (in.drums[d].voices[i] == v)
                return (n > 2u ? 0.75f : 0.45f) * (2.0f * (float)d / (float)(n - 1u) - 1.0f) + BESIDE[i];
    return 0.0f;
}
void score_begin(void)
{
    memset(&score, 0, sizeof score);
    memset(&in, 0, sizeof in);
    score.chord = -1;
    score_line_up(0);
}
float score_pull(void) { return fm_clampf(HOME + 1.4f * score.lean, -1.0f, 1.0f); }

/* ---- runs ---- */
static void voice_ladder(uint32_t v, ladder_t *l)
{
    int32_t b[2];
    band(v, energy(v), b);
    ladder(in.run, b[0], b[1], l);
}
static int32_t on(const run_t *r, const ladder_t *l)
{
    int32_t i;
    if (r->up) {
        for (i = 0; i < l->n; i++)
            if (l->note[i] > r->midi)
                return i;
        return -1;
    }
    for (i = l->n - 1; i >= 0; i--)
        if (l->note[i] < r->midi)
            return i;
    return -1;
}
static void next(uint32_t v)
{
    run_t *r = &score.runs[v];
    const float all = score.front[v] + score.back[v], share = score.front[v] / (all > 0.0f ? all : 1.0f);
    const int both = share <= 0.72f && share >= 0.28f;
    ladder_t l;
    int32_t i;
    voice_ladder(v, &l);
    if (!both)
        r->up = share > 0.72f;
    i = on(r, &l);
    if (i < 0) {
        r->over = 1;
        if (both) {
            r->up = !r->up;
            i = on(r, &l);
            if (i < 0)
                i = 0;
        } else {
            i = r->up ? 0 : l.n - 1;
        }
        r->rest = (int8_t)(4.0f * (1.0f - energy(v)) * chance((uint32_t)score.t, 80u + v));
    }
    r->midi = l.note[i];
}

/* ---- strikes and microphones ---- */
static void give(const drum_t *d, int front, float h)
{
    float *e = front ? score.front : score.back;
    uint32_t i;
    for (i = 0; i < d->n; i++) {
        const uint32_t v = d->voices[i];
        const float more = (1.0f - e[v]) * h;
        e[v] += more;
        score.quick[v] += (1.0f - score.quick[v]) * fm_minf(1.0f, 2.2f * h);
        h -= more;
    }
}
static uint32_t answers(drum_t *d)
{
    uint8_t awake[VOICES / 2];
    uint32_t i, n = 0;
    int32_t at = -1;
    for (i = 0; i < d->n; i++)
        if (!i || energy(d->voices[i]) > AWAKE) {
            if (d->voices[i] == d->now)
                at = (int32_t)n;
            awake[n++] = d->voices[i];
        }
    if (at >= 0 && !(score.runs[d->now].on && score.runs[d->now].over))
        return d->now;
    d->now = awake[(uint32_t)(at + 1) % n];
    score.runs[d->now].over = 0;
    return d->now;
}
int score_hit(uint32_t set, uint32_t half, uint64_t now, note_t *n)
{
    const int32_t at = seat(set);
    const uint32_t right = half > 1u, front = half & 1u;
    heard_t *h;
    drum_t *d;
    float most;
    uint32_t v, i;
    if (at < 0)
        return 0;
    d = &in.drums[2u * (uint32_t)at + right];
    most = in.lately[set].is && now - in.lately[set].at < BEFORE ? in.lately[set].x : 0.0f;
    give(d, (int)front, HIT);
    if (most > 0.0f)
        give(d, (int)front, HEARD * most);
    score.lean += ((right ? 1.0f : -1.0f) - score.lean) * LEAN;
    h = in.heard[set];
    for (i = 1; i < 8u; i++)                            /* in the place of one that is over, or of the oldest */
        if (in.heard[set][i].until < h->until)
            h = &in.heard[set][i];
    h->drum = (uint8_t)(d - in.drums);
    h->front = (uint8_t)front;
    h->until = now + HEARD_FOR;
    h->most = most;
    if (score.chord < 0)
        return 0;
    v = answers(d);
    if (score.runs[v].on) {
        next(v);
    } else {
        ladder_t l;
        voice_ladder(v, &l);
        score.runs[v] = (run_t){l.note[front ? 0 : l.n - 1], (uint8_t)front, 0, 1, 0};
    }
    *n = (note_t){1, (uint8_t)v, score.runs[v].midi, 1, 0.45f + 0.35f * energy(v), 2.0f * lasts(score.t), 0.0f};
    return 1;
}
void score_mic(uint32_t set, uint32_t level, uint64_t now)
{
    const float x = fm_sqrtf(unit(((float)level - MIC_LO) / (MIC_HI - MIC_LO)));
    const int32_t at = seat(set);
    uint32_t d, i;
    if (at < 0)
        return;
    if (!in.lately[set].is || x >= in.lately[set].x || now - in.lately[set].at >= BEFORE) {
        in.lately[set].x = x;
        in.lately[set].at = now;
        in.lately[set].is = 1;
    }
    for (d = 2u * (uint32_t)at; d < 2u * (uint32_t)at + 2u; d++)
        for (i = 0; i < in.drums[d].n; i++) {
            float *a = &score.air[in.drums[d].voices[i]];
            *a = x > *a ? x : *a + (x - *a) * 0.06f;
        }
    for (i = 0; i < 8u; i++) {
        heard_t *h = &in.heard[set][i];
        if (now < h->until && x > h->most) {
            give(&in.drums[h->drum], h->front, HEARD * (x - h->most));
            h->most = x;
        }
    }
}

/* ---- a step ---- */
static float to(float x, float goal, float up, float down) { return goal + (x - goal) * (goal > x ? up : down); }
static void fade(float s)
{
    const float hold = fm_expf(-s / HOLD_S), quick = fm_expf(-s / QUICK_S), breath = fm_expf(-s / BREATH_S), in_ = fm_expf(-s / 0.5f), up = fm_expf(-s / 0.6f), down = fm_expf(-s / 5.0f);
    float e[VOICES], a = 1.0f;
    uint32_t v;
    for (v = 0; v < VOICES; v++) {
        score.front[v] *= hold;
        score.back[v] *= hold;
        score.quick[v] *= quick;
        score.breath[v] = to(score.breath[v], score.air[v], in_, breath);
        score.air[v] *= 0.8f;
        e[v] = energy(v);
    }
    score.lean *= fm_expf(-s / LEAN_S);
    for (v = 0; v < VOICES; v++) {
        score.glow[v] = to(score.glow[v], unit(0.75f * e[v] + 0.15f * e[v ^ 1u] + 0.2f * e[(v + 4u) % 8u] + 0.3f * score.breath[v]), up, down);
        a *= (1.0f - 0.55f * e[v]) * (1.0f - 0.12f * score.breath[v]);
    }
    score.life = to(score.life, 1.0f - a, fm_expf(-s / 2.5f), fm_expf(-s / LIFE_S));
}

/* a choir's next chord: every voice to a near note. The costs are score.js's times ten, and so whole; from: twice the notes it comes from */
static void lead(const int32_t from[4], const uint8_t (*seats)[2], uint8_t best[4])
{
    ladder_t c[4];
    int32_t i, least = INT32_MAX, a, b, d, e;
    for (i = 0; i < 4; i++)
        ladder(in.sung, seats[i][0], seats[i][1], &c[i]);
#define MOVE(n, i) ((2 * (n) > from[i] ? 2 * (n) - from[i] : from[i] - 2 * (n)) * ((i) ? 5 : 2))
#define GAP(lo, hi) ((hi) - (lo) < ((lo) < 50 ? 5 : 3) ? 90 + 30 * ((hi) < (lo) ? (lo) - (hi) : 0) : (hi) - (lo) > 12 ? 10 * ((hi) - (lo) - 12) : 0)
    for (a = 0; a < c[0].n; a++) {
        const int32_t p = c[0].note[a], costa = MOVE(p, 0) + (pc((uint32_t)p) == in.root ? 0 : pc((uint32_t)p) == pc(in.root + 7u) ? 30 : 70);
        if (costa >= least)                             /* it only grows from here, so nothing better comes of it */
            continue;
        for (b = 0; b < c[1].n; b++) {
            const int32_t q = c[1].note[b], costb = costa + MOVE(q, 1) + GAP(p, q);
            if (costb >= least)
                continue;
            for (d = 0; d < c[2].n; d++) {
                const int32_t r = c[2].note[d], costd = costb + MOVE(r, 2) + GAP(q, r);
                if (costd >= least)
                    continue;
                for (e = 0; e < c[3].n; e++) {
                    const int32_t s = c[3].note[e];
                    const uint32_t has = 1u << pc((uint32_t)p) | 1u << pc((uint32_t)q) | 1u << pc((uint32_t)r) | 1u << pc((uint32_t)s);
                    const int32_t cost = costd + MOVE(s, 3) + GAP(r, s) + (4 - __builtin_popcount(has)) * 40 + (has >> in.third & 1u ? 0 : 200);
                    if (cost < least) {
                        least = cost;
                        best[0] = (uint8_t)p;
                        best[1] = (uint8_t)q;
                        best[2] = (uint8_t)r;
                        best[3] = (uint8_t)s;
                    }
                }
            }
        }
    }
}
static int starts(int32_t at)
{
    uint32_t i;
    for (i = 0; i < 7u; i++)
        if (STARTS[i] == at)
            return 1;
    return 0;
}
static void change(int32_t t, const form_t *f)
{
    static const float COMMON[4] = {0.25f, 0.7f, 1.0f, 0.12f};
    const int first = t == 0 || score.chord < 0;
    const float lean = fm_clampf(score_pull() + 0.25f * f->sway, -1.0f, 1.0f);
    const int32_t at = t % PHRASE, called = at == 0 || !starts(at);
    float odds[6], all = 0.0f, u;
    uint32_t i, c, root, three;
    int32_t from[VOICES];
    in.home = lean < 0.0f ? 5 : 0;
    for (i = 0; i < 6u; i++) {
        root = CHORDS[i].root;
        three = 1u << root | 1u << pc(root + (CHORDS[i].minor ? 3u : 4u)) | 1u << pc(root + 7u);
        odds[i] = fm_expf(1.9f * CHORDS[i].side * lean) * COMMON[first ? 2 : __builtin_popcount(three & in.three)] *
                  (i == in.home ? called ? 6.0f : 1.5f : at == STARTS[6] && root == 9u ? 3.0f : 1.0f);
        all += odds[i];
    }
    u = chance((uint32_t)t, 1) * all;
    for (c = 0; c < 6u; c++)
        if ((u -= odds[c]) < 0.0f)
            break;
    c %= 6u;
    root = CHORDS[c].root;
    in.root = (uint8_t)root;
    in.third = (uint8_t)pc(root + (CHORDS[c].minor ? 3u : 4u));
    in.three = 1u << root | 1u << in.third | 1u << pc(root + 7u);
    in.sung = in.three | 1u << pc(root + CHORDS[c].colours[0]) | (f->lush + 0.6f * score.life > 0.55f ? 1u << pc(root + CHORDS[c].colours[1]) : 0u);
    in.run = in.three | 1u << pc(root + CHORDS[c].colours[f->lush > (t == 1056 ? 0.4999f : 0.5001f)]);   /* at steps 1056, 2016 and 2496 it is 0.5: these go the way that rounding takes them in score.js */
    for (i = 0; i < VOICES; i++)
        from[i] = first ? REST[i][0] + REST[i][1] : 2 * score.parts[i];
    lead(from, REST, score.parts);
    lead(from + 4, REST + 4, score.parts + 4);
    score.chord = (int8_t)c;
    score.since = 0;
    in.leant = score.lean;
}

void score_step(step_t *o)
{
    const int32_t t = score.t;
    const float s = lasts(t);
    float sum = 0.0f;
    uint32_t i, v;
    o->s = s;
    o->n = 0;
    form(t, &o->f);
    fade(s);
    score.since++;
    o->choir = score.chord < 0 || (starts(t % PHRASE) && (score.since >= 12 || t == 0)) || (t % 8 == 0 && score.since >= 16 && fm_fabsf(score.lean - in.leant) > 0.2f);
    if (o->choir)
        change(t, &o->f);
    for (i = 0; i < 6u; i++) {
        const int32_t p = (t + STEPS - BELLS[i].at) % BELLS[i].every;
        int32_t which = -1;
        uint32_t k;
        ladder_t l;
        for (k = 0; k < BELLS[i].n && which < 0; k++)
            if (p == BELLS[i].notes[k][0])
                which = BELLS[i].notes[k][1];
        if (which < 0 && score.life > 0.2f + 0.09f * (float)i && p == BELLS[i].every / 2)
            which = BELLS[i].notes[0][1];
        if (which < 0)
            continue;
        ladder(in.run, BELLS[i].from, BELLS[i].from + 12, &l);
        o->note[o->n++] = (note_t){0, (uint8_t)i, l.note[which % l.n], 0, 0.3f + 0.2f * chance((uint32_t)t, 3u + i) + 0.25f * score.life, 8.0f * s, 0.05f * chance((uint32_t)t, 9u + i)};
    }
    for (v = 0; v < VOICES; v++)
        sum += energy(v);
    for (v = 0; v < VOICES; v++) {
        run_t *r = &score.runs[v];
        const float all = energy(v), e = fm_maxf(all, 0.85f * score.quick[v]);
        float rank = 1.0f, dense, late, vel;
        uint32_t round, k, more;
        int32_t b[2];
        if (!r->on)
            continue;
        if (all < 0.04f) {
            r->on = 0;
            continue;
        }
        round = rhythm(v, t, &rank);
        dense = fm_clampf((0.06f + 0.3f * e + 0.5f * e * e + 0.15f * score.breath[v] + 0.12f * (chance(round, 50u + v) - 0.5f)) / (1.0f + 0.12f * (sum - all)), 0.0f, 0.97f);
        if (rank >= dense)
            continue;
        if (r->rest > 0) {
            r->rest--;
            continue;
        }
        late = (float)(t % 2) * 0.14f * o->f.swing * s + 0.02f * chance((uint32_t)t, 60u + v);
        vel = 0.2f + 0.42f * e + 0.12f * (1.0f - rank);
        band(v, all, b);
        more = dense > 0.7f && chance((uint32_t)t, 70u + v) < 1.8f * (dense - 0.7f);
        for (k = 0; k <= more; k++) {
            if (k) {
                vel = 0.14f + 0.36f * e;
                late += 0.5f * s;
            }
            next(v);
            o->note[o->n++] = (note_t){1, (uint8_t)v, r->midi, 0, unit(vel + 0.14f * ((float)(r->midi - b[0]) / (float)(b[1] > b[0] ? b[1] - b[0] : 1) - 0.5f)), s * (2.2f - dense), late};
        }
    }
    score.t = (t + 1) % STEPS;
}
