/* What app/bongo.h makes of a stream of reports, for test_app.py: ten bytes in hex a line, what is in that socket after it out: what it holds, what is
 * held down, how loud, what was just struck. Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#include <stdio.h>
#include "../app/bongo.h"

int main(void)
{
    static socket_t s[SOCKETS];
    unsigned b[REPORT], i;
    while (scanf("%2x%2x%2x%2x%2x%2x%2x%2x%2x%2x", b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6, b + 7, b + 8, b + 9) == 10) {
        uint8_t r[REPORT];
        socket_t *t = &s[b[0] - 1u];
        for (i = 0; i < REPORT; i++)
            r[i] = (uint8_t)b[i];
        i = socket_feed(t, r);
        printf("%u %u %u %u\n", t->holds, t->down, t->mic, (unsigned)i);
    }
    return 0;
}
