/* How the piece sounds: ../../piece/sound.js in C, and there is why. What is another here: the delays hold 16 bits, as long as they have to be and no
 * longer; what rounding leaves goes into the next sample, so that it is no hiss that stays. The breath's noise is made as it goes. NOTES ring at
 * once, and fewer if the FM-1 cannot keep up (sound.limit). The singers, and half of the rest of the notes, are the second core's.
 * Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#include "fastmath.h"
#include "piece.h"
#include "plat.h"

#define EACH ((float)BLOCK / RATE)                      /* a block, s */
#define NEVER 1e9f

static float unit(float x) { return fm_clampf(x, 0.0f, 1.0f); }
static float mix(float a, float b, float x) { return a + (b - a) * x; }
static float hz(float midi) { return 440.0f * fm_exp2f((midi - 69.0f) * (1.0f / 12.0f)); }
static float over(float s) { return 1.0f - fm_expf(-EACH / s); }   /* how far something goes in a block that takes s seconds */
static float wrap(float x) { return x - fm_floorf(x); }

/* levels: sound.js's dB */
#define CHOIR 0.089125094f                              /* -21 */
#define BREATH 0.501187234f                             /* -6 */
#define OUT_HALL 0.707945784f                           /* -3 */
#define OUT_ECHO 0.707945784f                           /* -3 */
#define HALL_CHOIR 0.707945784f                         /* -3 */
#define HALL_BELLS 0.630957344f                         /* -4 */
#define HALL_RUNS 0.446683592f                          /* -7 */
#define HALL_ECHO 0.501187234f                          /* -6 */

typedef struct { float hz, dB, wide; } ring_t;
static const ring_t MOUTH[4][3][4] = {                  /* u, o, a. Bass; between bass and tenor; tenor; between alto and soprano: worked out by sound.js's between() */
    {{{350, 0, 40}, {600, -20, 80}, {2400, -32, 100}, {2675, -28, 120}}, {{400, 0, 40}, {750, -11, 80}, {2400, -21, 100}, {2600, -20, 120}}, {{600, 0, 60}, {1040, -7, 70}, {2250, -9, 110}, {2450, -9, 120}}},
    {{{350, 0, 40}, {600, -20, 70}, {2550, -24.5f, 100}, {2787.5f, -21, 120}}, {{400, 0, 55}, {775, -10.5f, 80}, {2500, -16.5f, 100}, {2700, -16, 125}}, {{625, 0, 70}, {1060, -6.5f, 80}, {2450, -8, 115}, {2675, -8.5f, 125}}},
    {{{350, 0, 40}, {600, -20, 60}, {2700, -17, 100}, {2900, -14, 120}}, {{400, 0, 70}, {800, -10, 80}, {2600, -12, 100}, {2800, -12, 130}}, {{650, 0, 80}, {1080, -6, 90}, {2650, -7, 120}, {2900, -8, 130}}},
    {{{325, 0, 50}, {700, -14, 60}, {2615, -32.5f, 170}, {3650, -40, 180}}, {{450, 0, 55}, {800, -10, 80}, {2830, -19, 100}, {3650, -25, 125}}, {{800, 0, 80}, {1150, -5, 90}, {2850, -26, 120}, {3700, -28, 130}}}};
static const float PLACE[VOICES] = {-0.55f, 0.25f, -0.25f, 0.55f, 0.45f, -0.35f, 0.35f, -0.45f};
static const struct { float cents, beats; } FOLD[2] = {{-1.5f, 5.3f}, {6.0f, 4.7f}};
#define FOLD2 0.5f
static const struct { float ratio, index, ring, dB; } RUN[VOICES] = {
    {1, 1, 1.2f, -18}, {2, 1, 1, -20}, {3, 0.9f, 1, -21}, {4, 0.8f, 0.9f, -22}, {2, 0.6f, 1.6f, -18}, {1, 0.7f, 1.4f, -20}, {5, 0.7f, 0.8f, -21}, {7, 0.5f, 1.3f, -22}};

/* ---- filters ---- */
typedef struct { float a, b, k, a1, a2, a3; } filter_t;
static void filter_set(filter_t *f, float at, float q)
{
    const float g = fm_tanf(FM_PI * fm_minf(at / RATE, 0.45f));
    f->k = 1.0f / q;
    f->a1 = 1.0f / (1.0f + g * (g + f->k));
    f->a2 = g * f->a1;
    f->a3 = g * f->a2;
}
static inline __attribute__((always_inline)) float settled(float x) { return x < 1e-20f && x > -1e-20f ? 0.0f : x; }   /* or silence would run on ever smaller numbers */
#define STATE const float a1 = f->a1, a2 = f->a2, a3 = f->a3; float a = f->a, b = f->b; uint32_t i
#define NEXT(x) const float d = (x) - b, v = a1 * a + a2 * d, w = b + a2 * a + a3 * d; a = 2.0f * v - a; b = 2.0f * w - b
RAM_CODE static void filter_band(filter_t *f, const float *from, float *to, float g)
{
    const float out = g * f->k;
    STATE;
    for (i = 0; i < BLOCK; i++) { NEXT(from[i]); (void)w; to[i] += out * v; }
    f->a = settled(a); f->b = settled(b);
}
RAM_CODE static void filter_low(filter_t *f, const float *from, float *to, float g)
{
    STATE;
    for (i = 0; i < BLOCK; i++) { NEXT(from[i]); to[i] += g * w; }
    f->a = settled(a); f->b = settled(b);
}
RAM_CODE static void filter_high(filter_t *f, float *x)
{
    const float k = f->k;
    STATE;
    for (i = 0; i < BLOCK; i++) { NEXT(x[i]); x[i] = x[i] - k * v - w; }
    f->a = settled(a); f->b = settled(b);
}

/* ---- buffers: a voice's folds and breath, and its mouth; and what each core has made: choir, bells, runs, left and right ---- */
enum { CHOIRS, BELL, RUNS, KINDS };
static float throat[BLOCK] POOL, mouth[BLOCK] POOL, made[2][KINDS][2][BLOCK] POOL;
static float hall_in[2][BLOCK] POOL, echo_in[2][BLOCK] POOL;

/* ---- singers ---- */
typedef struct { uint8_t on, held; float f, amp, wait, rise, done, end, p, q; } throat_t;   /* held: nobody has let it go yet, so end says nothing */
typedef struct {
    float left, right, out, sway, breath, to_out, to_sway, to_breath, turns[2], beats[2];
    struct { filter_t filter; float f, q, g, to_f, to_q, to_g; } rings[4];
    filter_t chest;
    throat_t throats[4];
    uint8_t midi;                                       /* 0: none */
} singer_t;
static singer_t singers[VOICES];
static float noise[BLOCK];
static struct { uint32_t seed; float a, b, c; filter_t high; } air;

struct sound sound;
static uint32_t seed;
static float chance(void) { seed = seed * 1664525u + 1013904223u; return (float)(seed >> 8) * (1.0f / 16777216.0f); }

static void breathe(void)                               /* the next of the noise that all singers draw from */
{
    const float *const end = noise + BLOCK;
    float *x, a = air.a, b = air.b, c = air.c;
    uint32_t s = air.seed;
    for (x = noise; x < end; x++) {
        float w;
        s = s * 1664525u + 1013904223u;
        w = (float)(int32_t)(s ^ 0x80000000u) * (1.0f / 2147483648.0f);   /* -1 .. 1 */
        a = 0.99765f * a + 0.099046f * w;
        b = 0.963f * b + 0.2965164f * w;
        c = 0.57f * c + 1.0526913f * w;
        *x = 0.11f * (a + b + c + 0.1848f * w);
    }
    air.a = a; air.b = b; air.c = c; air.seed = s;
    FAR(filter_high)(&air.high, noise);
}

typedef struct { float p, q, inc, inc2, a, da; } fold_t;
RAM_CODE static void folds(float *to, uint32_t from, fold_t *s)
{
    const float inc = s->inc, inc2 = s->inc2, da = s->da, per = 1.0f / inc, per2 = 1.0f / inc2, top = 1.0f - inc, top2 = 1.0f - inc2;
    float p = s->p, q = s->q, a = s->a;
    uint32_t i;
    for (i = from; i < BLOCK; i++) {
        float y, z;
        p += inc; if (p >= 1.0f) p -= 1.0f;
        q += inc2; if (q >= 1.0f) q -= 1.0f;
        y = 2.0f * p - 1.0f;
        z = 2.0f * q - 1.0f;
        if (p < inc) { const float t = p * per; y -= t + t - t * t - 1.0f; } else if (p > top) { const float t = (p - 1.0f) * per; y -= t * t + t + t + 1.0f; }
        if (q < inc2) { const float t = q * per2; z -= t + t - t * t - 1.0f; } else if (q > top2) { const float t = (q - 1.0f) * per2; z -= t * t + t + t + 1.0f; }
        to[i] += a * (y + FOLD2 * z);
        a += da;
    }
    s->p = p; s->q = q;
}
RAM_CODE static void add(float *to, const float *from, float g) { uint32_t i; for (i = 0; i < BLOCK; i++) to[i] += g * from[i]; }
RAM_CODE static void add_slope(float *to, const float *from, float g, float d) { uint32_t i; for (i = 0; i < BLOCK; i++) { to[i] += g * from[i]; g += d; } }

static float slow, quick, soft;                         /* over(0.4), over(0.2), over(0.05) */
static uint32_t first_sample(float wait) { return wait <= 0.0f ? 0u : wait >= BLOCK ? BLOCK : (uint32_t)wait + ((float)(uint32_t)wait < wait); }
static void sing(singer_t *c, float *l, float *r)
{
    float *const in = throat, *const out = mouth;
    float bend[2], b, was;
    uint32_t i, j, sounds = 0;
    c->out += (c->to_out - c->out) * slow;
    c->sway += (c->to_sway - c->sway) * slow;
    for (i = 0; i < 2u; i++) {
        c->turns[i] = wrap(c->turns[i] + c->beats[i] * EACH);
        bend[i] = fm_exp2f((FOLD[i].cents + 11.0f * c->sway * fm_sin_turns(c->turns[i])) * (1.0f / 1200.0f)) * (1.0f / RATE);
    }
    for (j = 0; j < 4u; j++) {
        throat_t *t = &c->throats[j];
        fold_t f;
        uint32_t from;
        int goes;
        if (!t->on)
            continue;
        if (!sounds)
            memset(in, 0, BLOCK * sizeof *in);
        from = first_sample(t->wait);
        goes = t->held || t->end > 0.0f;
        was = t->amp;
        t->wait = fm_maxf(t->wait - BLOCK, -1.0f);
        if (!t->held)
            t->end -= BLOCK;
        if (from == BLOCK)
            continue;
        if (goes) {
            t->done = fm_minf(t->rise, t->done + (float)(BLOCK - from));
            t->amp = 0.5f * fm_sin_turns(0.25f * t->done / t->rise);
        } else {
            t->amp *= 1.0f - EACH + 0.5f * EACH * EACH;   /* exp(-EACH) */
            if (t->amp < 1e-3f) {
                t->on = 0;
                t->amp = 0.0f;
            }
        }
        f = (fold_t){t->p, t->q, t->f * bend[0], t->f * bend[1], 0.85f * was, 0.85f * (t->amp - was) / (float)(BLOCK - from)};
        FAR(folds)(in, from, &f);
        t->p = f.p;
        t->q = f.q;
        sounds = 1;
    }
    b = c->breath;
    c->breath += (c->to_breath - b) * soft;
    if (c->breath > 1e-5f) {
        if (!sounds)
            memset(in, 0, BLOCK * sizeof *in);
        FAR(add_slope)(in, noise, b, (c->breath - b) * (1.0f / BLOCK));
        sounds = 1;
    }
    memset(out, 0, BLOCK * sizeof *out);
    for (j = 0; j < 4u; j++) {
        c->rings[j].f += (c->rings[j].to_f - c->rings[j].f) * quick;
        c->rings[j].q += (c->rings[j].to_q - c->rings[j].q) * quick;
        c->rings[j].g += (c->rings[j].to_g - c->rings[j].g) * quick;
        if (sounds) {
            filter_set(&c->rings[j].filter, c->rings[j].f, c->rings[j].q);
            FAR(filter_band)(&c->rings[j].filter, in, out, c->rings[j].g);
        }
    }
    if (!sounds)
        return;
    FAR(filter_low)(&c->chest, in, out, 0.16f);
    FAR(add)(l, out, c->out * c->left);
    FAR(add)(r, out, c->out * c->right);
}
static void let(singer_t *c, float at)
{
    uint32_t j;
    for (j = 0; j < 4u; j++) {
        throat_t *t = &c->throats[j];
        if (!t->on || !t->held)
            continue;
        if (t->wait > at)
            t->on = 0;
        else {
            t->held = 0;
            t->end = at;
        }
    }
}
void sound_hush(void)
{
    uint32_t v;
    for (v = 0; v < VOICES; v++) {
        let(&singers[v], 0.0f);
        singers[v].midi = 0;
    }
}
void sound_sing(const uint8_t parts[VOICES], float at, int soon)
{
    uint32_t v, j;
    for (v = 0; v < VOICES; v++) {
        singer_t *c = &singers[v];
        const float wait = at + (0.12f * (float)(v % 4u) + (v < 4u ? 0.0f : sound.beat)) * RATE;
        throat_t *t = 0;
        if (parts[v] == c->midi)
            continue;
        let(c, wait);
        c->midi = parts[v];
        for (j = 0; j < 4u && !t; j++)
            if (!c->throats[j].on)
                t = &c->throats[j];
        if (!t)
            for (t = &c->throats[0], j = 1; j < 4u; j++)
                if (c->throats[j].amp < t->amp)
                    t = &c->throats[j];
        *t = (throat_t){1, 1, hz(parts[v]), 0.0f, wait, (soon ? 1.6f : mix(2.5f, 4.0f, sound.f.soft)) * RATE, 0.0f, 0.0f, 0.0f, 0.0f};
        t->p = chance();
        t->q = chance();
    }
}
void sound_air(uint32_t v, float x) { singers[v].to_breath = BREATH * x * x; }

/* ---- bells and runs ---- */
typedef struct { uint8_t on, run; float wait, stay, p, q, dp, dq, amp, index, up, fall, dull, left, right; int32_t rise; } ringing_t;
static ringing_t notes[NOTES] POOL;
static ringing_t *ringing[NOTES];                       /* those that are on */
#define SINE 1024                                       /* a straight line between these is off by 5e-6 at most */
static float sine[SINE + 1] POOL;

RAM_CODE static void ring(float *l, float *r, uint32_t from, ringing_t *s)
{
    const float dp = s->dp, dq = s->dq, up = s->up, fall = s->fall, dull = s->dull, left = s->left, right = s->right;
    float p = s->p, q = s->q, amp = s->amp, index = s->index;
    uint32_t i = from;
    while (i < BLOCK) {
        const int rising = s->rise > 0;
        uint32_t end = BLOCK;
        float more = 0.0f, times = fall;
        if (rising) {
            if (s->rise < (int32_t)(BLOCK - i))
                end = i + (uint32_t)s->rise;
            s->rise -= (int32_t)(end - i);
            more = up;
            times = 1.0f;
        }
        for (; i < end; i++) {
            const float u = q * SINE;
            const int32_t j = (int32_t)u;
            const float x = sine[j], w = (p + index * (x + (u - (float)j) * (sine[j + 1] - x))) * SINE + 4.0f * SINE;
            const int32_t h = (int32_t)w, k = h & (SINE - 1);
            const float y = sine[k], v = amp * (y + (w - (float)h) * (sine[k + 1] - y));
            l[i] += left * v;
            r[i] += right * v;
            p += dp; if (p >= 1.0f) p -= 1.0f;
            q += dq; if (q >= 1.0f) q -= 1.0f;
            amp = amp * times + more;
            index *= dull;
        }
    }
    s->p = p; s->q = q; s->amp = amp; s->index = index;
}
typedef struct { float dB, ratio, index, bright, attack, ring; } how_t;
static void strike(int run, float wait, float f, float vel, float place, const how_t *h)
{
    const float turn = (fm_clampf(place, -1.0f, 1.0f) + 1.0f) * 0.125f;   /* of a whole one */
    const int32_t rise = (int32_t)fm_maxf(1.0f, h->attack * RATE + 0.5f);
    ringing_t *n = &notes[0];
    uint32_t i;
    for (i = 0; i < NOTES && notes[i].on; i++)
        if (notes[i].amp < n->amp && notes[i].rise <= 0)
            n = &notes[i];
    if (i < NOTES)
        n = &notes[i];
    *n = (ringing_t){1, (uint8_t)run, wait, (float)rise + h->ring * RATE, 0.0f, 0.0f, f / RATE, fm_minf(0.5f, f * h->ratio / RATE), 0.0f, h->index * vel / FM_TWO_PI,
                     fm_db2lin(h->dB) * vel / (float)rise, fm_expf(-6.9f / (h->ring * RATE)), fm_expf(-3.0f / (h->bright * RATE)), fm_sin_turns(turn + 0.25f), fm_sin_turns(turn), rise};
}
void sound_note(const note_t *n, float at, float place)
{
    const form_t *f = &sound.f;
    const float pitch = hz((float)n->midi + 0.08f * (chance() - 0.5f)), wait = at + n->late * RATE;
    how_t h;
    if (!n->run) {
        h = (how_t){-16.0f, 4.0f - 0.5f * f->glass, mix(0.25f, 1.1f, f->bright), mix(0.12f, 1.6f, f->glass), 0.004f + 0.09f * f->soft, mix(3.0f, 7.0f, f->glass)};
        strike(0, wait, pitch, n->vel, mix(0.25f, 0.8f, f->wide) * place, &h);
        return;
    }
    h = (how_t){RUN[n->v].dB, RUN[n->v].ratio, RUN[n->v].index * mix(0.5f, 1.5f, 0.5f * f->bright + 0.5f * score.life) * (n->now ? 1.4f : 1.0f), RUN[n->v].ring * mix(0.1f, 0.5f, f->glass),
                n->now ? 0.003f : 0.004f + 0.045f * f->soft, RUN[n->v].ring * n->lasts * mix(2.5f, 5.0f, f->glass) * (n->now ? 1.3f : 1.0f)};
    strike(1, wait, pitch, n->vel, place, &h);
}
static uint32_t gather(void)                            /* the notes that are on; of more than sound.limit the faintest have to go, in 30 ms */
{
    uint32_t i, n = 0, staying = 0;
    for (i = 0; i < NOTES; i++)
        if (notes[i].on) {
            ringing[n++] = &notes[i];
            staying += notes[i].stay > 0.03f * RATE;
        }
    for (; staying > sound.limit; staying--) {
        ringing_t *least = 0;
        for (i = 0; i < n; i++)
            if (ringing[i]->stay > 0.03f * RATE && (!least || (ringing[i]->rise <= 0 && (least->rise > 0 || ringing[i]->amp < least->amp))))
                least = ringing[i];
        least->stay = 0.03f * RATE;
        least->rise = 0;
        least->fall = 0.99479f;                         /* 60 dB in 30 ms */
    }
    sound.live = (uint8_t)n;
    return n;
}
static void play(ringing_t *s, float (*to)[2][BLOCK])
{
    const uint32_t from = first_sample(s->wait);
    s->wait = fm_maxf(s->wait - BLOCK, -1.0f);
    if (from == BLOCK)
        return;
    FAR(ring)(to[s->run ? RUNS : BELL][0], to[s->run ? RUNS : BELL][1], from, s);
    s->stay -= (float)(BLOCK - from);
    if (s->stay <= 0.0f)
        s->on = 0;
}

/* ---- the two cores ---- */
static void notes_of(uint32_t core, uint32_t from, uint32_t end)
{
    for (; from < end; from++)
        play(ringing[from], made[core]);
}
static void second(uint32_t n)                          /* the singers, and the first n notes */
{
    uint32_t v;
    memset(made[1], 0, sizeof made[1]);
    for (v = 0; v < VOICES; v++)
        sing(&singers[v], made[1][CHOIRS][0], made[1][CHOIRS][1]);
    notes_of(1, 0, n);
}

/* ---- the echoes ---- */
#define ECHO (44299 + BLOCK + 3)                        /* 0.75 of the slowest beat, 1.339 s, and room for a block */
#define ECHO_IS 20000.0f                                /* a sample of 1, in 16 bits: the highest seen was 0.61 */
typedef struct { int16_t x[3][ECHO]; } echo_lines_t;    /* left, right, and what will first be heard on the right */
static struct { uint32_t at; int32_t whole; float part, goal, step, jump, back, send, loud, to_back, to_send, to_loud, rest[3]; } echo;
/* How far apart the echoes are: whole samples and a part of one. In one number of 32 bits the part would be too coarse to glide by */
static void echo_apart(float x) { echo.whole = (int32_t)x; echo.part = x - (float)echo.whole; }
static float echo_to_go(float goal) { return goal - (float)echo.whole - echo.part; }
static echo_lines_t lines POOL;

/* what is left over stays within one; anything else is no number, and would never be one again */
static inline __attribute__((always_inline)) float left_over(float x) { return x > -1.0f && x < 1.0f ? x : 0.0f; }
static inline __attribute__((always_inline)) int16_t sixteen(float x, float *rest)   /* and what is left over, for the next */
{
    int32_t n;
    x += *rest;
    n = (int32_t)x;
    *rest = x - (float)n;
    return (int16_t)(n > 32767 ? 32767 : n < -32768 ? -32768 : n);
}
typedef struct { float *main[2], *hall[2]; const float *in[2]; float loud, by; } echoing_t;
RAM_CODE static void echo_run(const echoing_t *e)
{
    int16_t *const l = lines.x[0], *const r = lines.x[1], *const first = lines.x[2];
    const float send = echo.send * ECHO_IS, back = echo.back, step = echo.step;
    float part = echo.part, loud = e->loud * (1.0f / ECHO_IS), rest[3];
    const float by = e->by * (1.0f / ECHO_IS);
    int32_t at = (int32_t)echo.at, whole = echo.whole;
    uint32_t i;
    for (i = 0; i < 3u; i++)
        rest[i] = echo.rest[i];
    for (i = 0; i < BLOCK; i++) {
        int32_t a = at - whole, b;
        float x, y, z, u, v;
        if (a < 0) a += ECHO;
        b = a - 1;
        if (b < 0) b += ECHO;
        x = l[a]; x += part * ((float)l[b] - x);
        y = r[a]; y += part * ((float)r[b] - y);
        z = first[a]; z += part * ((float)first[b] - z);
        l[at] = sixteen(send * e->in[0][i] + back * y, &rest[0]);
        first[at] = sixteen(send * e->in[1][i], &rest[2]);
        r[at] = sixteen(z + back * x, &rest[1]);
        u = loud * x;
        v = loud * y;
        e->main[0][i] += OUT_ECHO * u;
        e->main[1][i] += OUT_ECHO * v;
        e->hall[0][i] += HALL_ECHO * u;
        e->hall[1][i] += HALL_ECHO * v;
        if (++at == ECHO) at = 0;
        part += step;
        if (part >= 1.0f) { part -= 1.0f; whole++; } else if (part < 0.0f) { part += 1.0f; whole--; }
        loud += by;
    }
    for (i = 0; i < 3u; i++)
        echo.rest[i] = left_over(rest[i]);
    echo.at = (uint32_t)at;
    echo.whole = whole;
    echo.part = part;
}
static void echoes(float *ml, float *mr)
{
    const float was = echo.loud;
    const echoing_t e = {{ml, mr}, {hall_in[0], hall_in[1]}, {echo_in[0], echo_in[1]}, was, (echo.loud = was + (echo.to_loud - was) * over(echo.to_loud > 0.0f ? 0.5f : 0.01f), (echo.loud - was) * (1.0f / BLOCK))};
    const float back = echo.back, send = echo.send;
    FAR(echo_run)(&e);
    echo.back = back + (echo.to_back - back) * slow;
    echo.send = send + (echo.to_send - send) * slow;
    if (echo.step > 0.0f ? echo_to_go(echo.goal) <= 0.0f : echo_to_go(echo.goal) >= 0.0f)
        echo.step = 0.0f;
    if (echo.jump > 0.0f && echo.loud < 0.003f) {
        echo_apart(echo.jump);
        echo.jump = 0.0f;
        echo.to_loud = 1.0f;
    }
}

/* ---- the hall ---- */
#define DRIFT 24.0f
#define HALL_IS 8192.0f                                 /* a sample of 1, in 16 bits: the highest seen was 1.74 */
#define SMEAR_IS 20000.0f                               /* and here 0.62 */
#define HALL_GAIN 0.16f
static const uint16_t LONG[16] = {1482, 1655, 1837, 2024, 2215, 2419, 2625, 2833, 3049, 3270, 3494, 3727, 3975, 4223, 4481, 4747};   /* sound.js's ms, at RATE */
static const uint16_t SMEAR[2][6] = {{207, 159, 560, 410, 1019, 1398}, {234, 179, 633, 463, 1151, 1580}};
#define ROOM 50u                                        /* 2 DRIFT and one more, and the sample after that */
static int16_t hall_line[49056 + 16 * ROOM] POOL, smear_line[7993] POOL;     /* LONG and SMEAR added up; hall_begin sees to it */
static float across[16][BLOCK] POOL;                    /* what comes out of the sixteen */
static struct { int16_t *x; uint32_t size, at; float last, keep, damp, turn, rest; } hall[16];
static struct { int16_t *x; uint32_t size, at; float g, rest; } smear[2][6];
static filter_t hall_high[2], tilt_filter[2];
static float tilt, to_tilt;
int sound_fits;

typedef struct { const int16_t *x; uint32_t from, size; float part, keep, damp, last; } reading_t;
RAM_CODE static void hall_read(reading_t *t, float *to, float *side, float sign)
{
    const int16_t *const x = t->x;
    const uint32_t size = t->size;
    const float part = t->part, damp = t->damp, in = t->keep * (1.0f - damp) * (1.0f / HALL_IS);
    float last = t->last, before;
    uint32_t k = t->from, i;
    before = x[k ? k - 1u : size - 1u];
    for (i = 0; i < BLOCK; i++) {
        const float a = x[k];
        last = in * (a + part * (before - a)) + last * damp;
        before = a;
        to[i] = last;
        side[i] += sign * last;
        if (++k == size) k = 0;
    }
    t->last = last;
}
RAM_CODE static void hall_cross(float *p, float *q, float *r, float *s)   /* two of the four rounds of sums and differences */
{
    uint32_t i;
    for (i = 0; i < BLOCK; i++) {
        const float a = p[i] + r[i], b = q[i] + s[i], c = p[i] - r[i], d = q[i] - s[i];
        p[i] = a + b;
        q[i] = a - b;
        r[i] = c + d;
        s[i] = c - d;
    }
}
RAM_CODE static void hall_write(int16_t *x, uint32_t at, uint32_t size, const float *from, const float *in, float *rest)
{
    float left = *rest;
    uint32_t i;
    for (i = 0; i < BLOCK; i++) {
        x[at] = sixteen((0.25f * HALL_IS) * from[i] + HALL_IS * in[i], &left);
        if (++at == size) at = 0;
    }
    *rest = left_over(left);
}
RAM_CODE static void hall_smear(int16_t *d, uint32_t at, uint32_t size, float g, float *x, float *rest)
{
    float left = *rest;
    uint32_t i;
    for (i = 0; i < BLOCK; i++) {
        const float y = (float)d[at] * (1.0f / SMEAR_IS), v = x[i] + g * y;
        d[at] = sixteen(SMEAR_IS * v, &left);
        x[i] = y - g * v;
        if (++at == size) at = 0;
    }
    *rest = left_over(left);
}
static uint32_t on_by(uint32_t at, uint32_t size) { at += BLOCK; return at >= size ? at - size : at; }
static void hall_run(float *l, float *r)                /* l and r go in and are overwritten by what comes out */
{
    static float side[2][BLOCK] POOL;
    float *const x[2] = {l, r};
    uint32_t i, j, k;
    for (i = 0; i < 2u; i++)
        for (k = 0; k < 6u; k++) {
            FAR(hall_smear)(smear[i][k].x, smear[i][k].at, smear[i][k].size, smear[i][k].g, x[i], &smear[i][k].rest);
            smear[i][k].at = on_by(smear[i][k].at, smear[i][k].size);
        }
    memset(side, 0, sizeof side);
    for (j = 0; j < 16u; j++) {
        float d;
        uint32_t whole;
        reading_t t;
        hall[j].turn = wrap(hall[j].turn + (0.23f + 0.037f * (float)j) * EACH);
        d = (float)LONG[j] + DRIFT * (1.0f + 0.95f * fm_sin_turns(hall[j].turn));
        whole = (uint32_t)d;
        t = (reading_t){hall[j].x, hall[j].at >= whole ? hall[j].at - whole : hall[j].at + hall[j].size - whole, hall[j].size, d - (float)whole, hall[j].keep, hall[j].damp, hall[j].last};
        FAR(hall_read)(&t, across[j], side[j & 1u], j & 4u ? -HALL_GAIN : HALL_GAIN);
        hall[j].last = t.last;
    }
    for (j = 0; j < 4u; j++)
        FAR(hall_cross)(across[j], across[j + 4u], across[j + 8u], across[j + 12u]);
    for (j = 0; j < 16u; j += 4u)
        FAR(hall_cross)(across[j], across[j + 1u], across[j + 2u], across[j + 3u]);
    for (j = 0; j < 16u; j++) {
        FAR(hall_write)(hall[j].x, hall[j].at, hall[j].size, across[j], x[j & 1u], &hall[j].rest);
        hall[j].at = on_by(hall[j].at, hall[j].size);
    }
    memcpy(l, side[0], sizeof side[0]);
    memcpy(r, side[1], sizeof side[1]);
}
static void hall_begin(void)
{
    const float c = fm_sin_turns(4000.0f / RATE + 0.25f);
    uint32_t i, j, at = 0;
    for (j = 0; j < 16u; j++) {
        const float n = (float)LONG[j] * (-3.0f * 3.32192809f / RATE), keep = fm_exp2f(n / 9.0f), r = fm_exp2f(2.0f * n * (1.0f / 5.5f - 1.0f / 9.0f)), m = 1.0f - r * c;
        hall[j].x = hall_line + at;
        hall[j].size = LONG[j] + ROOM;
        at += hall[j].size;
        hall[j].keep = keep;
        hall[j].damp = (m - fm_sqrtf(m * m - (1.0f - r) * (1.0f - r))) / (1.0f - r);
        hall[j].turn = wrap(2.4f * (float)j / FM_TWO_PI);
    }
    sound_fits = at <= sizeof hall_line / sizeof *hall_line;
    for (at = i = 0; i < 2u; i++)
        for (j = 0; j < 6u; j++) {
            smear[i][j].x = smear_line + at;
            smear[i][j].size = SMEAR[i][j];
            at += SMEAR[i][j];
            smear[i][j].g = j < 4u ? 0.7f : 0.6f;
        }
    sound_fits &= at <= sizeof smear_line / sizeof *smear_line;
}

/* ---- the way out ---- */
#define AHEAD 96u
static struct { float level, goal, g, held, l[256], r[256]; uint32_t at; } way;
static float edge(float x)
{
    const float a = fm_fabsf(x);
    return a < 0.7f ? x : (x < 0.0f ? -1.0f : 1.0f) * (0.7f + 0.28f * fm_tanhf((a - 0.7f) * (1.0f / 0.28f)));
}
static void finish(float *l, float *r, float loud, float loud1)
{
    const float up = 7.5557e-4f, down = 5.6687e-5f, fast = 3.70865e-2f, slowly = 2.83406e-4f, d = (loud1 - loud) * (1.0f / BLOCK);   /* 1 - exp(-1 / (s RATE)), s = 0.03, 0.4, 0.0006, 0.08 */
    float level = way.level, goal = way.goal, g = way.g, h = way.held;
    uint32_t at = way.at, i;
    for (i = 0; i < BLOCK; i++) {
        const float a = fm_maxf(fm_fabsf(l[i]), fm_fabsf(r[i]));
        float x, y, top;
        uint32_t j;
        level += (a - level) * (a > level ? up : down);
        if (!(i & 15u)) {
            const float over16 = 6.02059991f * fm_log2f(level + 1e-9f) + 16.0f;
            goal = fm_db2lin(9.7f - (over16 < -6.0f ? 0.0f : over16 > 6.0f ? 0.6f * over16 : 0.6f / 24.0f * (over16 + 6.0f) * (over16 + 6.0f)));
        }
        g += (goal - g) * 0.06f;
        x = l[i] * g;
        y = r[i] * g;
        top = fm_maxf(fm_fabsf(x), fm_fabsf(y)) * loud;
        if (top > 0.8f) {
            const float want = 0.8f / top;
            h += (want - h) * (want < h ? fast : slowly);
        } else {
            h += (1.0f - h) * slowly;
        }
        way.l[at] = x;
        way.r[at] = y;
        j = (at + 256u - AHEAD) & 255u;
        at = (at + 1u) & 255u;
        l[i] = edge(way.l[j] * h * loud);
        r[i] = edge(way.r[j] * h * loud);
        loud += d;
    }
    way.level = level; way.goal = goal; way.g = g; way.held = h; way.at = at;
}

/* ---- what the player calls ---- */
void sound_begin(void)
{
    uint32_t v, i;
    memset(singers, 0, sizeof singers);
    memset(notes, 0, sizeof notes);
    memset(&air, 0, sizeof air);
    memset(&echo, 0, sizeof echo);
    memset(&way, 0, sizeof way);
    memset(hall, 0, sizeof hall);
    memset(smear, 0, sizeof smear);
    memset(hall_high, 0, sizeof hall_high);
    memset(tilt_filter, 0, sizeof tilt_filter);
    memset(&lines, 0, sizeof lines);
    memset(hall_line, 0, sizeof hall_line);
    memset(smear_line, 0, sizeof smear_line);
    sound.beat = 1.3f;
    sound.f = (form_t){.glass = 0.5f, .bright = 0.5f, .soft = 0.5f, .wide = 0.5f};
    sound.limit = NOTES;
    sound.live = 0;
    seed = 3785621505u;                                 /* where sound.js's stands once it has made its noise */
    air.seed = 1;
    slow = over(0.4f);
    quick = over(0.2f);
    soft = over(0.05f);
    for (i = 0; i <= SINE; i++)
        sine[i] = fm_sin_turns((float)i / SINE);
    filter_set(&air.high, 500.0f, 1.12f);
    for (v = 0; v < VOICES; v++) {
        singer_t *c = &singers[v];
        c->left = fm_sin_turns((PLACE[v] + 1.0f) * 0.125f + 0.25f);
        c->right = fm_sin_turns((PLACE[v] + 1.0f) * 0.125f);
        c->sway = c->to_sway = 0.35f;
        for (i = 0; i < 2u; i++) {
            c->turns[i] = wrap(0.13f * (float)v + 0.37f * (float)i);
            c->beats[i] = FOLD[i].beats + 0.09f * (float)v;
        }
        for (i = 0; i < 4u; i++) {
            c->rings[i].f = c->rings[i].to_f = MOUTH[v % 4u][0][i].hz;
            c->rings[i].q = c->rings[i].to_q = MOUTH[v % 4u][0][i].hz / (1.7f * MOUTH[v % 4u][0][i].wide);
        }
        filter_set(&c->chest, 420.0f, 1.12f);
    }
    hall_begin();
    filter_set(&hall_high[0], 110.0f, 0.8f);
    filter_set(&hall_high[1], 110.0f, 0.8f);
    tilt = to_tilt = 3000.0f;
    echo.goal = 0.75f * sound.beat * RATE;
    echo_apart(echo.goal);
    echo.back = echo.to_back = 0.4f;
    echo.send = echo.to_send = 0.3f;
    echo.loud = echo.to_loud = 1.0f;
    way.goal = way.g = way.held = 1.0f;
}

void sound_shape(const form_t *f, float beat)
{
    const float apart = fm_minf(0.75f * beat * RATE, 44299.0f);
    uint32_t v, i;
    sound.f = *f;
    sound.beat = beat;
    for (v = 0; v < VOICES; v++) {
        singer_t *c = &singers[v];
        const float open = 2.0f * unit(0.55f * f->vowel + 0.6f * score.glow[v] + 0.15f * score.breath[v] + (v < 4u ? 0.05f : -0.05f));
        const uint32_t k = open >= 1.0f;
        const ring_t *a = MOUTH[v % 4u][k], *b = MOUTH[v % 4u][k + 1u];
        for (i = 0; i < 4u; i++) {
            const float x = mix(a[i].hz, b[i].hz, open - (float)k);
            c->rings[i].to_f = i ? x : fm_maxf(x, c->midi ? hz(c->midi) : 0.0f);
            c->rings[i].to_q = c->rings[i].to_f / (1.7f * mix(a[i].wide, b[i].wide, open - (float)k));
            c->rings[i].to_g = fm_db2lin(mix(a[i].dB, b[i].dB, open - (float)k) + (i ? 10.0f * mix(0.2f, 1.0f, f->bright) : 0.0f));
        }
        c->to_out = CHOIR * ((0.42f + 0.22f * f->tide) * (v < 4u ? 0.7f + 0.45f * f->choirs : 1.15f - 0.45f * f->choirs) + 0.6f * score.glow[v]);
        c->to_sway = unit(0.35f + 0.65f * score.glow[v]);
    }
    to_tilt = 900.0f * fm_exp2f(2.6f * unit(0.35f * f->bright + 0.65f * score.life));
    if (fm_fabsf(apart - echo.goal) > 0.002f * beat * RATE) {
        echo.jump = apart;
        echo.step = 0.0f;
        echo.to_loud = 0.0f;
    } else if (!(echo.jump > 0.0f)) {
        echo.step = echo_to_go(apart) / (beat * RATE);
    }
    echo.goal = apart;
    echo.to_send = 0.18f + 0.3f * f->echo + 0.15f * score.life;
    echo.to_back = 0.28f + 0.25f * f->echo + 0.1f * score.life;
}

RAM_CODE static void join(float *main, float *hall, float *echo_to, const float *choir, const float *bell1, const float *bell2)
{
    uint32_t i;
    for (i = 0; i < BLOCK; i++) {
        const float c = choir[i], b = bell1[i] + bell2[i];
        main[i] = c + b;
        hall[i] = HALL_CHOIR * c + HALL_BELLS * b;
        echo_to[i] = b;
    }
}
RAM_CODE static void join_runs(float *main, float *hall, float *echo_to, const float *x)
{
    uint32_t i;
    for (i = 0; i < BLOCK; i++) {
        main[i] += x[i];
        hall[i] += HALL_RUNS * x[i];
        echo_to[i] += x[i];
    }
}
void sound_render(float *l, float *r, float loud, float loud1)
{
    /* one unit: a note. The singers are about 24 of them. What is left over after those goes to both alike */
    const uint32_t n = gather(), to_second = n > 24u ? (n - 24u) / 2u : 0u;
    float *const main[2] = {l, r};                      /* all comes together where it goes out */
    uint32_t i;
    int on2;
    breathe();
    on2 = plat_cpu2_on() && plat_cpu2_run(second, to_second);
    memset(made[0], 0, sizeof made[0]);
    if (!on2)
        second(to_second);
    notes_of(0, to_second, n);
    if (on2 && plat_cpu2_wait() != 0)                   /* given up in the middle: this block goes without what it had; from the next on there is one core */
        memset(made[1], 0, sizeof made[1]);
    tilt += (to_tilt - tilt) * quick;
    for (i = 0; i < 2u; i++) {
        float *const runs = made[0][RUNS][i], *const x = throat;
        FAR(join)(main[i], hall_in[i], echo_in[i], made[1][CHOIRS][i], made[0][BELL][i], made[1][BELL][i]);
        FAR(add)(runs, made[1][RUNS][i], 1.0f);
        memset(x, 0, sizeof throat);
        filter_set(&tilt_filter[i], tilt, 1.12f);
        FAR(filter_low)(&tilt_filter[i], runs, x, 1.0f);
        FAR(join_runs)(main[i], hall_in[i], echo_in[i], x);
    }
    echoes(main[0], main[1]);
    FAR(filter_high)(&hall_high[0], hall_in[0]);
    FAR(filter_high)(&hall_high[1], hall_in[1]);
    hall_run(hall_in[0], hall_in[1]);
    FAR(add)(main[0], hall_in[0], OUT_HALL);
    FAR(add)(main[1], hall_in[1], OUT_HALL);
    finish(l, r, loud, loud1);
}
