/* The score and its sound together, and what comes in from outside: ../../piece/player.js in C. Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#include "fastmath.h"
#include "piece.h"
#include "plat.h"

static const float BELL_AT[6] = {-0.8f, 0.7f, -0.4f, 0.9f, 0.2f, -0.6f};
#define UP_S 1.5f
#define DOWN_S 1.2f

/* what comes in waits here for the next block: the main loop writes, the audio interrupt reads */
#define ROOM 64u
static struct { uint8_t what, a; uint16_t b; } queue[ROOM];
static volatile uint32_t put, got;

static struct {
    uint64_t at;                                        /* samples so far */
    float due, level, loud, air[VOICES];                /* due: samples from now until the next step */
    uint8_t going;
} me;
static volatile state_t shown;

void piece_begin(void)
{
    memset(&me, 0, sizeof me);
    put = got = 0;
    score_begin();
    sound_begin();
}
int piece_take(uint32_t what, uint32_t a, uint32_t b)   /* 0: no room left, which takes an interrupt or a main loop that stands still */
{
    if (put - got >= ROOM)
        return 0;
    queue[put % ROOM].what = (uint8_t)what;
    queue[put % ROOM].a = (uint8_t)a;
    queue[put % ROOM].b = (uint16_t)b;
    __asm__ volatile("" ::: "memory");
    put++;
    return 1;
}
static void breathe(float more)
{
    uint32_t v;
    for (v = 0; v < VOICES; v++) {
        const float x = score.air[v];
        if (x > me.air[v] + more && fm_fabsf(x - me.air[v]) > 0.005f)
            sound_air(v, me.air[v] = x);
    }
}
static void take(uint32_t what, uint32_t a, uint32_t b)
{
    note_t n;
    if (what == TAKE_SETS)
        score_line_up(a);
    else if (what == TAKE_TO)
        score.t = score_step_at((float)b);
    else if (what == TAKE_GO && a != me.going) {
        me.going = (uint8_t)a;
        me.due = 0.0f;
        if (!a)
            sound_hush();
        else if (score.chord >= 0)
            sound_sing(score.parts, 0.0f, 1);
    }
    if (!me.going)
        return;
    if (what == TAKE_MIC) {
        score_mic(a, b, me.at);
        breathe(0.02f);
    } else if (what == TAKE_HIT && score_hit(a, b, me.at, &n)) {
        sound_note(&n, 0.0f, score_place(n.v));
    }
}
static float step(float at)
{
    static step_t o;
    const int32_t t = score.t;
    const int soon = score.since < 40 && t > 0;
    uint32_t i;
    score_step(&o);
    sound.beat = 4.0f * o.s;
    if (o.choir)
        sound_sing(score.parts, at, soon);
    if (o.choir || t % 4 == 0)
        sound_shape(&o.f, 4.0f * o.s);
    for (i = 0; i < o.n; i++)
        sound_note(&o.note[i], at, o.note[i].run ? score_place(o.note[i].v) : BELL_AT[o.note[i].v]);
    breathe(-1.0f);
    return o.s;
}
int piece_render(float *l, float *r)
{
    const float was = me.level, was_beat = sound.beat;
    uint32_t i, bad = 0;
    for (; got != put; got++)
        take(queue[got % ROOM].what, queue[got % ROOM].a, queue[got % ROOM].b);
    shown.going = me.going;
    shown.chord = score.chord;
    shown.pull = score_pull();
    shown.seconds = score_begins(score.t);
    if (!me.going && !(was > 0.0f))
        return 0;
    while (me.going && me.due < BLOCK)
        me.due += step(me.due) * RATE;
    me.due -= BLOCK;
    me.level = me.going ? fm_minf(1.0f, was + (float)BLOCK / RATE / UP_S) : fm_maxf(0.0f, was - (float)BLOCK / RATE / DOWN_S);
    sound_render(l, r, was, me.level);
    me.at += BLOCK;
    for (i = 0; i < BLOCK; i++) {
        const float a = fm_fabsf(l[i]), b = fm_fabsf(r[i]);
        bad |= !(a < 2.0f) | !(b < 2.0f);
        me.loud = fm_maxf(me.loud, fm_maxf(a, b));
    }
    if (bad) {                                          /* no number any more (some FM-1s' second cores misread memory, says fm1-base): it would */
        const uint8_t limit = sound.limit;              /* never go away by itself, so the sound begins anew, and the score goes on */
        sound_begin();
        sound.limit = limit;
        sound.beat = was_beat;
        if (me.going && score.chord >= 0)
            sound_sing(score.parts, 0.0f, 1);
        memset(l, 0, BLOCK * sizeof *l);
        memset(r, 0, BLOCK * sizeof *r);
        me.loud = 0.0f;
    }
    shown.loud = me.loud;
    return 1;
}
void piece_state(state_t *s)
{
    *s = shown;
    me.loud = 0.0f;
}
#ifdef PLAT_HOST
void piece_full(void) { me.level = 1.0f; }              /* the tests begin with it all the way in */
#endif
