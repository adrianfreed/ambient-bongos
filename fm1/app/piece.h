/* The piece on the FM-1: ../../piece in C. score.c decides which notes when, as score.js does, and sound.c computes how they sound, as sound.js
 * does, in numbers of 32 bits; the numbers and the reasons for them are explained there. Everything here runs in the audio interrupt.
 * ../test/test_piece.py holds both against the originals. Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#pragma once
#include <stdint.h>
#ifdef PLAT_HOST
#include <string.h>
#else                                                   /* the FM-1's compiler comes without it; felucca-bsp has these two (chip/libc.c) */
void *memset(void *to, int c, unsigned n);
void *memcpy(void *to, const void *from, unsigned n);
#endif

#define RATE 44100
#define BLOCK 128                                       /* samples at a time, as in sound.js */
#define STEPS 3360                                      /* sixteenths in the 15 minutes */
#define VOICES 8
#define SETS 4                                          /* one adapter's sockets */
#ifndef NOTES
#define NOTES 48                                        /* of bells and runs at a time; sound.js has 96. CHOSEN, from the FM-1's speed: see README.md */
#endif

#ifdef PLAT_HOST
#define RAM_CODE                                        /* plat.h says what these two are: PLAT_RAM_CODE, PLAT_FAR, PLAT_POOL */
#define FAR(fn) (fn)
#define POOL
#else
#define RAM_CODE __attribute__((section(".app_ram"), noinline))
static inline __attribute__((always_inline)) void *far_ptr(void *fn) { void *volatile held = fn; return held; }
#define FAR(fn) ((__typeof__(&(fn)))far_ptr((void *)&(fn)))
#define POOL __attribute__((section(".pool")))
#endif

typedef struct {                                        /* what changes by itself over the 15 minutes: score.js, form() */
    float bright, vowel, glass, soft, choirs, wide, echo, lush, swing, sway, tide;
} form_t;
typedef struct { uint8_t run, v, midi, now; float vel, lasts, late; } note_t;   /* run: of a run, else a bell; now: a strike's own; s */
typedef struct {
    float s;                                            /* how long the step lasts, s */
    form_t f;
    uint8_t choir, n;                                   /* the choirs' chord is another one; how many notes */
    note_t note[6 + 2 * VOICES];
} step_t;

/* ---- score.c ---- */
typedef struct { uint8_t midi, up, over, on; int8_t rest; } run_t;
typedef struct {
    int32_t t;                                          /* the step to come */
    float front[VOICES], back[VOICES], quick[VOICES], air[VOICES], breath[VOICES], glow[VOICES], life, lean;
    run_t runs[VOICES];
    int8_t chord;                                       /* -1 none yet, else its place in CHORDS */
    uint8_t parts[VOICES], sets, set[SETS];             /* what the choirs sing; the sets that are there, by their sockets */
    int32_t since;
} score_t;
extern score_t score;
void score_begin(void);
void score_line_up(uint32_t in);                        /* the sets that are there, a bit each; none: one, to play on the keys */
int score_hit(uint32_t set, uint32_t half, uint64_t now, note_t *n);    /* now: samples. 1: n answers */
void score_mic(uint32_t set, uint32_t level, uint64_t now);
void score_step(step_t *o);
float score_pull(void);                                 /* -1 B minor .. 1 D major */
float score_place(uint32_t v);                          /* -1 left .. 1 right */
float score_begins(int32_t t);                          /* s */
int32_t score_step_at(float s);
extern const char *const CHORD_NAME[6];

/* ---- sound.c ---- */
extern struct sound { float beat; form_t f; uint8_t limit, live; } sound;    /* limit: how many notes may ring now, NOTES at most */
void sound_begin(void);
void sound_shape(const form_t *f, float beat);
void sound_sing(const uint8_t parts[VOICES], float at, int soon);            /* at: samples from now */
void sound_hush(void);
void sound_air(uint32_t v, float x);
void sound_note(const note_t *n, float at, float place);
void sound_render(float *l, float *r, float loud, float loud1);              /* BLOCK samples */

/* ---- player.c ---- */
enum { TAKE_GO, TAKE_SETS, TAKE_MIC, TAKE_HIT, TAKE_TO };   /* 1 or 0; a bit for each; set, level; set, half; seconds */
void piece_begin(void);
int piece_take(uint32_t what, uint32_t a, uint32_t b);  /* 1: taken */
int piece_render(float *l, float *r);                   /* BLOCK samples. 0: silent */
typedef struct { uint8_t going; int8_t chord; float pull, seconds, loud; } state_t;
void piece_state(state_t *s);                           /* loud: the highest sample since the last time */
