/* The piece as the FM-1 has it, on a computer, for test_piece.mjs:  piece SECONDS FROM SOUND NOTES [CORES [LIMIT]] < WHAT
   WHAT: lines "sample what a b", in order of time (../app/piece.h, TAKE_). SOUND: both channels as floats. NOTES: a line for each note and chord.
   CORES: 2, 1, or 0 for no sound, which takes most of the time. LIMIT: so many notes at once from half way on;
   rest: what rounding left is no number then, which nobody hears; voice: how loud a voice is.
   Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#include <stdio.h>
#include <stdlib.h>
#include "../app/piece.h"

static FILE *said;
static unsigned long long now;
static int second_core;
void piece_full(void);
extern int sound_fits;
int plat_cpu2_on(void) { return second_core; }
int plat_cpu2_run(void (*fn)(uint32_t), uint32_t arg) { fn(arg); return 1; }
int plat_cpu2_wait(void) { return 0; }

#define sound_note real_note
#define sound_sing real_sing
#define sound_render real_render
#include "../app/sound.c"
#undef sound_note
#undef sound_sing
#undef sound_render
void sound_note(const note_t *n, float at, float place)
{
    fprintf(said, "%s %.3f %d %d %.5f %.4f %.3f\n", n->run ? n->now ? "now" : "run" : "bell", (double)now + (double)at + (double)n->late * RATE, n->v, n->midi, (double)n->vel, (double)n->lasts, (double)place);
    real_note(n, at, place);
}
void sound_sing(const uint8_t parts[VOICES], float at, int soon)
{
    int v;
    fprintf(said, "choir %.3f %s", (double)now + (double)at, CHORD_NAME[score.chord]);
    for (v = 0; v < VOICES; v++)
        fprintf(said, " %d", parts[v]);
    fprintf(said, "\n");
    real_sing(parts, at, soon);
}

static int silent;
void sound_render(float *l, float *r, float loud, float loud1)
{
    if (!silent)
        real_render(l, r, loud, loud1);
}

int main(int n, char **arg)
{
    float l[BLOCK] = {0}, r[BLOCK] = {0}, lr[2 * BLOCK];
    unsigned long long end, at = ~0ull;
    unsigned what = 0, a = 0, b = 0, most = 0, last, i, limit = 0, later = 0;
    int nan = 0;
    FILE *out;
    if (n < 5)
        return 2;
    end = (unsigned long long)(atof(arg[1]) * RATE);
    out = fopen(arg[3], "wb");
    said = fopen(arg[4], "w");
    second_core = n > 5 && arg[5][0] == '2';
    silent = n > 5 && arg[5][0] == '0';
    if (!out || !said)
        return 2;
    limit = n > 6 ? (unsigned)atoi(arg[6]) : 0;
    nan = n > 6 && arg[6][0] == 'r' ? 1 : n > 6 && arg[6][0] == 'v' ? 2 : 0;
    piece_begin();
    if (!sound_fits)
        return 3;
    last = scanf("%llu %u %u %u", &at, &what, &a, &b) != 4;
    for (; now < end; now += BLOCK) {
        while (!last && at <= now) {
            piece_take(what, a, b);
            last = scanf("%llu %u %u %u", &at, &what, &a, &b) != 4;
        }
        if (!now) {
            piece_take(TAKE_TO, 0, (unsigned)atoi(arg[2]));
            piece_take(TAKE_GO, 1, 0);
            piece_full();
        }
        if (nan && now >= end / 2) {
            if (nan == 1)
                smear[0][2].rest = hall[3].rest = echo.rest[1] = 0.0f / 0.0f;
            else
                singers[2].out = 0.0f / 0.0f;
            nan = 0;
        }
        if (limit && now >= end / 2)
            sound.limit = (uint8_t)limit;
        if (!piece_render(l, r))
            for (i = 0; i < BLOCK; i++)
                l[i] = r[i] = 0.0f;
        if (sound.live > most)
            most = sound.live;
        if (now > end / 2 + RATE / 10 && sound.live > later)
            later = sound.live;
        for (i = 0; i < BLOCK; i++) {
            lr[2 * i] = l[i];
            lr[2 * i + 1] = r[i];
        }
        fwrite(lr, sizeof lr, 1, out);
    }
    fprintf(said, "most %u %u\n", most, later);
    return fclose(out) || fclose(said);
}
