/* What the HS-WU025 adapter's reports say, ten bytes for one socket at a time: ../../recordings/README.md has the bytes, ../../bongos.py
 * (look, Socket.feed) the rules, which are the same here; ../test/decoder.py holds the two against each other.
 * Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#pragma once
#include <stdint.h>

#define ADAPTER 0x00791846u                             /* USB vendor << 16 | product */
#define SOCKETS 4u                                      /* a report's first byte: the socket, 1..4 */
#define REPORT 10u                                      /* its length */
#define NEAR 16                                         /* how near the sticks' bytes have to be to what bongos give, which have none */
#define STEADY 5u                                       /* reports in a row before a socket counts as filled or as empty: 40 ms */

enum { NOTHING, BONGOS, SOMETHING_ELSE };               /* what is in a socket */
enum { LEFT_FAR, LEFT_NEAR, RIGHT_FAR, RIGHT_NEAR, HALVES, START = HALVES };

typedef struct {
    uint8_t holds, seems, steady;
    uint8_t down;                                       /* held down: a bit for each half, and Start's */
    uint8_t mic;                                        /* how loud the microphone hears it: about 10 in a quiet room */
} socket_t;

static uint32_t socket_look(const uint8_t *r)           /* what this report's socket seems to hold */
{
    static const uint8_t CORNER[4] = {0x00, 0xFF, 0xFF, 0x00}, EMPTY[6] = {0x80, 0x80, 0x80, 0x80, 0, 0};
    uint32_t i, bongos = 1, empty = !r[1] && !r[2];
    for (i = 0; i < 4u; i++) {
        int32_t off = (int32_t)r[3u + i] - CORNER[i];
        bongos &= off <= NEAR && off >= -NEAR;
    }
    for (i = 0; i < 6u; i++)
        empty &= r[3u + i] == EMPTY[i];
    return bongos ? BONGOS : empty ? NOTHING : SOMETHING_ELSE;
}

static uint32_t socket_feed(socket_t *s, const uint8_t *r)   /* the socket's next report: the halves just struck, a bit each */
{
    static const uint8_t BIT[HALVES + 1] = {3, 2, 0, 1, 9};   /* where they are among the report's buttons */
    uint32_t bits = r[1] | (uint32_t)r[2] << 8, now = socket_look(r), down = 0, struck, i;
    s->steady = now != s->seems ? 1u : s->steady < 255u ? s->steady + 1u : 255u;
    s->seems = (uint8_t)now;
    for (i = 0; i <= HALVES; i++)
        down |= (bits >> BIT[i] & 1u) << i;
    if (now != s->holds) {
        if (s->steady >= STEADY) {
            s->holds = (uint8_t)now;
            s->down = (uint8_t)down;                    /* what is held down when they come is no strike */
        }
        return 0;
    }
    if (now != BONGOS)
        return 0;
    struck = down & ~(uint32_t)s->down & ((1u << HALVES) - 1u);
    s->down = (uint8_t)down;
    s->mic = r[8];
    return struck;
}
