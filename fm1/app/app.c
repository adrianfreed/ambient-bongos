/* The bongos on an FM-1: see app.h.
 * Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#include "bongo.h"
#include "piece.h"

/* ---- parameters, each with its basis ---- */
#define ALONE_MS 3000u                                  /* no computer for so long: the port reads the bongos. A computer resets a device within some tenths */
                                                        /* of a second of its cable going in (not measured); this leaves room */
#define FADE_MS 300u                                    /* a strike's light fades over this: a choice, about nine pictures */
#define KEY_MS 100u                                     /* and its key is lit for this, or as long as it is held: a choice */
#define SAID_MS 6000u                                   /* how long "no game controller" stays: a choice */
#define MIC_LO 8                                        /* the microphone's bar begins here, just under a quiet room's 9 to 11, */
#define MIC_HI 129                                      /* and is full at the loudest in ../../recordings */
#define MIC_FALL 4                                      /* and falls by at most this for each report of its set, 125 a second: a choice, so that a strike can be seen */

/* the page's colours (../../page) */
#define C_BACK RGB(0x17, 0x13, 0x0F)
#define C_TEXT RGB(0xF3, 0xE9, 0xDA)
#define C_SOFT RGB(0xB8, 0xA5, 0x8C)
#define C_HEAD RGB(0xEC, 0xE6, 0xD8)
#define C_LIT RGB(0xFF, 0x9A, 0x1F)
#define C_HOOP RGB(0x3D, 0x4A, 0x47)
#define C_WOOD RGB(0xA5, 0x60, 0x2C)
#define C_DARK RGB(0x3A, 0x2A, 0x1C)
#define C_GOOD RGB(0x74, 0xC8, 0x7A)
#define C_BAD RGB(0xE8, 0x5C, 0x4A)

#define KEY_MIC 60u                                     /* what the microphone says of a strike on a key, and what it says KEY_MIC_MS later: as a click on the page */
#define KEY_MIC_AFTER 10u
#define KEY_MIC_MS 60u
#define TURN_S 15                                       /* a click of SELECT goes this far through the piece's 900 s: a choice, one turn and a bit for all of it */
#define LEAST 16u                                       /* no fewer notes than this however busy the FM-1 is, and how it goes down and up again: choices */
#define LEAST_ALONE 4u                                  /* or than this without the second core */
#define DOWN 4u
#define GONE 1536u                                      /* samples until the notes that had to go are quiet, 30 ms and a little: before that no more go */
#define UP_BELOW 80u                                    /* %: one more note each second while the render takes less */
#define FULL 8300000.0f                                 /* the template's full scale */
#define GLIDE 0.004f                                    /* MASTER's way to where it was turned, for each sample */

enum { HEADER_H = 32, STAGE_H = 144, FOOT_H = 240 - HEADER_H - STAGE_H };

typedef struct {
    socket_t s;
    uint8_t loud;                                       /* the microphone's bar */
    uint32_t hits[HALVES], at[HALVES];                  /* strikes since the set came, and when the last one was */
} set_t;
static set_t set[SOCKETS];

static struct {
    uint8_t host, chosen;                               /* the port reads the bongos; SEL has chosen, so it stays as it is */
    uint8_t computer;                                   /* one is there, awake or not */
    uint8_t refused;                                    /* the USBH_MSG_ of a device that is not the adapter, for SAID_MS */
    uint32_t resets, alone, refused_at;
    uint32_t btn, keys;
    uint32_t reports, second, rate;                     /* reports in this second, since when, and in the last one */
    uint32_t head, foot, numbers[2], there;             /* what the header and the foot show, told by numbers; and the stage: which sets */
    const char *told[2];                                /* or which words */
    uint8_t all;                                        /* draw everything */
    char say[2][20];
    uint32_t say_until;
    uint8_t stopped;                                    /* PLAY */
    uint32_t pressed, quiet_at[SOCKETS];                /* keys held down; when a strike on one is over (0: none) */
    uint32_t lined_up;                                  /* the sets that the piece knows of */
    state_t piece;
    uint32_t most;                                      /* the highest load since a computer asked */
    uint32_t load, looked;                              /* what the screen says, and since when */
} ui;

/* ---- what comes in ---- */
static void forget(void)                                /* no adapter: no bongos */
{
    memset(set, 0, sizeof set);
    ui.reports = ui.rate = 0;
    ui.second = plat_ms();
}

static void take(const uint8_t *r, uint32_t n, uint32_t now)
{
    uint32_t id = plat_usb_host_id(), struck, was, h;
    set_t *b;
    ui.reports++;
    if (n != REPORT || r[0] < 1u || r[0] > SOCKETS || (id && id != ADAPTER))
        return;
    b = &set[r[0] - 1u];
    was = b->s.holds;
    struck = socket_feed(&b->s, r);
    if (b->s.holds != was) {                            /* bongos put in or pulled out: they count from 0 */
        memset(b->hits, 0, sizeof b->hits);
        memset(b->at, 0, sizeof b->at);
        b->loud = 0;
    }
    for (h = 0; h < HALVES; h++)
        if (struck >> h & 1u) {
            b->hits[h]++;
            b->at[h] = now;
            piece_take(TAKE_HIT, r[0] - 1u, h);
        }
    if (b->s.holds == BONGOS)
        piece_take(TAKE_MIC, r[0] - 1u, b->s.mic);
    if (b->s.holds == BONGOS)
        b->loud = b->s.mic + MIC_FALL >= b->loud ? b->s.mic : (uint8_t)(b->loud - MIC_FALL);
}

static void port(uint32_t now)                          /* a computer or the bongos? SEL says, else whether a computer is there */
{
    uint32_t btn = plat_buttons(), sel = btn & ~ui.btn & 1u << B_SEL;
    int m;
    ui.btn = btn;
    if (sel) {
        ui.host = !ui.host;
        ui.chosen = 1;
        plat_usb_host(ui.host);
    } else if (!ui.host && !ui.chosen) {
        /* a computer shows by resetting the bus, before macOS may ask whether the FM-1 is allowed; when it sleeps, its 5 V stay */
        if (plat_usb_alive() || plat_usb_resets() != ui.resets)
            ui.computer = 1;
        else if (plat_battery_charging() <= 0)
            ui.computer = 0;
        ui.resets = plat_usb_resets();
        if (ui.computer)
            ui.alone = now;
        else if (now - ui.alone >= ALONE_MS)
            plat_usb_host(ui.host = 1);
    }
    m = plat_usb_host_msg();
    if (m == USBH_MSG_NOMIDI || m == USBH_MSG_LOW || m == USBH_MSG_MIDI) {
        ui.refused = (uint8_t)m;
        ui.refused_at = now;
    } else if (m != USBH_MSG_NONE) {
        ui.refused = 0;
        forget();
    }
    if (ui.refused && ui.refused != USBH_MSG_MIDI && now - ui.refused_at >= SAID_MS)
        ui.refused = 0;
}

static uint32_t sets_in(void)                           /* which sockets hold bongos, a bit each */
{
    uint32_t i, in = 0;
    for (i = 0; i < SOCKETS; i++)
        in |= (uint32_t)(set[i].s.holds == BONGOS) << i;
    return in;
}

static const uint8_t WHITE[SOCKETS * HALVES] = PLAT_WHITE_KEYS;   /* the 16 white keys are the 16 halves: a set after the other, as /btn has them */

static void play(uint32_t was, uint32_t now)            /* PLAY, SELECT, and the keys, which strike the sets that are there; without any, the first */
{
    const uint32_t keys = plat_keys(), in = sets_in(), down = keys & ~ui.pressed;
    const int32_t turned = plat_enc(EN_SELECT);
    uint32_t k;
    ui.pressed = keys;
    if (ui.btn & ~was & 1u << B_PLAY)
        ui.stopped ^= (uint8_t)piece_take(TAKE_GO, ui.stopped, 0);
    if (turned) {
        piece_state(&ui.piece);
        piece_take(TAKE_TO, 0, (uint32_t)((((int32_t)ui.piece.seconds + TURN_S * turned) % 900 + 900) % 900));
    }
    if (in != ui.lined_up && piece_take(TAKE_SETS, in, 0))
        ui.lined_up = in;
    for (k = 0; k < SOCKETS * HALVES; k++)
        if (down >> WHITE[k] & 1u) {                    /* (the score takes none of a set that is not there) */
            piece_take(TAKE_HIT, k / HALVES, k % HALVES);
            piece_take(TAKE_MIC, k / HALVES, KEY_MIC);
            ui.quiet_at[k / HALVES] = (now + KEY_MIC_MS) | 1u;
        }
    for (k = 0; k < SOCKETS; k++)
        if (ui.quiet_at[k] && (int32_t)(now - ui.quiet_at[k]) >= 0) {
            piece_take(TAKE_MIC, k, KEY_MIC_AFTER);
            ui.quiet_at[k] = 0;
        }
}

#define ASK 119u                                        /* control change on channel 16: how is it going? The answers are 110 to 116: the load, %, now and */
#define ANSWER 110u                                     /* at most; notes that ring, and may; is the second core at work; reports a second / 4; renders that took over 90 % */
static volatile uint32_t overloads;
static void answer(uint32_t asked)                      /* ../load.py; a value over 127 is 127 */
{
    static uint32_t before;
    const uint32_t were = overloads, v[7] = {plat_cpu_pct(), ui.most, sound.live, sound.limit, (uint32_t)plat_cpu2_on(), ui.rate / 4u, were - before};
    uint32_t i;
    if ((asked & 0xFFFF00u) != (0xBFu << 8 | ASK << 16))
        return;
    for (i = 0; i < 7u; i++)
        plat_midi_out(0x0Bu | 0xBFu << 8 | (ANSWER + i) << 16 | (v[i] < 127u ? v[i] : 127u) << 24);
    before = were;
    ui.most = 0;
}

static void input(void)
{
    uint8_t r[64];
    uint32_t now = plat_ms(), was = ui.btn, n, k, keys = 0, midi;
    port(now);
    if (plat_cpu_pct() > ui.most)
        ui.most = plat_cpu_pct();
    while (plat_midi_in(&midi, 0))                      /* all of it: 41 messages unread keep out what the installer sends */
        answer(midi);
    while ((n = plat_usb_host_report(r, sizeof r)) != 0)
        take(r, n, now);
    play(was, now);
    if (now - ui.second >= 1000u) {
        ui.rate = (ui.reports * 1000u + (now - ui.second) / 2u) / (now - ui.second);
        ui.reports = 0;
        ui.second = now;
    }
    for (k = 0; k < SOCKETS * HALVES; k++) {
        const set_t *b = &set[k / HALVES];
        uint32_t h = k % HALVES;
        if (b->s.holds == BONGOS && ((b->s.down >> h & 1u) || (b->hits[h] && now - b->at[h] < KEY_MS)))
            keys |= 1u << WHITE[k];
        if (ui.pressed >> WHITE[k] & 1u && (ui.lined_up ? ui.lined_up : 1u) >> k / HALVES & 1u)
            keys |= 1u << WHITE[k];
    }
    if (keys != ui.keys)
        plat_leds(0, ui.keys = keys);
}

/* ---- the picture ---- */
/* The canvas is a strip, since the piece needs the memory: what is higher is drawn once for each strip of it, and only what falls in counts */
static int32_t strip_y, strip_h;
#define STRIPS(w, h) for (strip_y = 0; strip_y < (h) && begin(w, h); strip_y += strip_h)
static int begin(int32_t w, int32_t h)
{
    strip_h = (int32_t)APP_CANVAS_PX / w < h - strip_y ? (int32_t)APP_CANVAS_PX / w : h - strip_y;
    cv_begin((uint32_t)w, (uint32_t)strip_h, C_BACK);
    return 1;
}
static void blit(uint32_t x, uint32_t y) { cv_blit(x, y + (uint32_t)strip_y); }
static void rect(int32_t x, int32_t y, int32_t w, int32_t h, uint16_t c) { cv_rect(x, y - strip_y, w, h, c); }
static int32_t text(int32_t x, int32_t y, const felucca_font_t *f, const char *s, uint16_t c) { return cv_text(x, y - strip_y, f, s, c); }

static uint16_t mix(uint16_t a, uint16_t b, uint32_t t) /* from a (0) to b (64) */
{
    uint32_t s = 64u - t;
    return (uint16_t)(((a >> 11) * s + (b >> 11) * t + 32u) >> 6 << 11 | ((a >> 5 & 63u) * s + (b >> 5 & 63u) * t + 32u) >> 6 << 5 |
                      ((a & 31u) * s + (b & 31u) * t + 32u) >> 6);
}

static uint32_t root(uint32_t v)                        /* the square root, rounded down */
{
    uint32_t r = 0, b;
    for (b = 1u << 10; b; b >>= 1)
        if ((r | b) * (r | b) <= v)
            r |= b;
    return r;
}

/* a disc around the corner (cx, cy) of four pixels, its far half in one colour and its near half in another, its edge smooth
 * against `around` */
static void disc(int32_t cx, int32_t cy, int32_t r, uint16_t far, uint16_t near, uint16_t around)
{
    int32_t y, x, k;
    for (y = -r; y < r; y++) {
        uint16_t c = y < 0 ? far : near;
        int32_t w[4], in = r, out = 0;                  /* half the chord at four heights of this row, in 1/16 pixel */
        if (cy + y < strip_y || cy + y >= strip_y + strip_h)
            continue;
        for (k = 0; k < 4; k++) {
            int32_t h = 16 * y + 4 * k + 2;
            w[k] = (int32_t)root((uint32_t)(256 * r * r - h * h));
            if (w[k] / 16 < in)
                in = w[k] / 16;
            if ((w[k] + 15) / 16 > out)
                out = (w[k] + 15) / 16;
        }
        rect(cx - in, cy + y, 2 * in, 1, c);
        for (x = in; x < out; x++) {
            uint32_t part = 0;
            for (k = 0; k < 4; k++)
                part += (uint32_t)clamp(w[k] - 16 * x, 0, 16);
            cv_pset(cx + x, cy + y - strip_y, mix(around, c, part));
            cv_pset(cx - 1 - x, cy + y - strip_y, mix(around, c, part));
        }
    }
}

static void put(char *to, const char *s) { while ((*to++ = *s++) != 0) {} }
static char *number(char *to, uint32_t v)               /* returns its end */
{
    char t[10];
    uint32_t n = 0;
    do
        t[n++] = (char)('0' + v % 10u);
    while ((v /= 10u) != 0u);
    while (n)
        *to++ = t[--n];
    *to = 0;
    return to;
}
static void text_mid(int32_t cx, int32_t cy, const felucca_font_t *f, const char *s, uint16_t c)
{
    text(cx - text_w(f, s) / 2, cy - f->h / 2, f, s, c);
}

/* a set from above, as the player has it before them, in a canvas of its own: two drums, their far halves up, and on each half how often
 * it was struck; between them the set's number and Start; below them its microphone */
typedef struct { uint8_t down, loud, glow[HALVES]; uint32_t hits[HALVES]; } face_t;   /* all that its picture shows */
static face_t face[SOCKETS];

static void draw_set(int32_t w, int32_t h, const face_t *f, uint32_t n)   /* a strip of it */
{
    int32_t r = w / 4 - 3 < h / 2 - 9 ? w / 4 - 3 : h / 2 - 9, bar = r / 7, hoop = r / 9 + 1, cy = (h - 2 * r - 5 - bar) / 2 + r, d;
    int32_t left = w / 4 - r, wide = w - 2 * left, start = r / 7 + 1;
    char t[12];
    uint32_t i;
    for (d = 0; d < 2; d++) {
        int32_t cx = w / 4 + d * (w / 2);
        disc(cx, cy, r, C_HOOP, C_HOOP, C_BACK);
        disc(cx, cy, r - hoop, mix(C_HEAD, C_LIT, f->glow[2 * d]), mix(C_HEAD, C_LIT, f->glow[2 * d + 1]), C_HOOP);
        rect(cx - r + hoop, cy - 1, 2 * (r - hoop), r > 40 ? 3 : 2, C_HOOP);
        for (i = 0; i < 2u; i++) {
            number(t, f->hits[2u * (uint32_t)d + i] % 1000u);
            text_mid(cx, cy + (i ? 1 + r * 9 / 20 : -r * 9 / 20), r > 40 ? &FONT_M : &FONT_XS, t, C_DARK);
        }
    }
    number(t, n + 1u);
    text_mid(w / 2, cy - r * 4 / 5, r > 40 ? &FONT_B : &FONT_XS, t, C_SOFT);
    i = f->down >> START & 1u ? C_LIT : C_WOOD;
    disc(w / 2, cy + r * 3 / 4, start, (uint16_t)i, (uint16_t)i, C_BACK);
    rect(left, cy + r + 5, wide, bar, C_DARK);
    rect(left, cy + r + 5, wide * clamp((int32_t)f->loud - MIC_LO, 0, MIC_HI - MIC_LO) / (MIC_HI - MIC_LO), bar, C_LIT);
}

static void draw_sets(uint32_t in, uint32_t now)        /* those whose picture is another now: a full stage takes the screen 13 ms */
{
    uint32_t n = (uint32_t)__builtin_popcount(in), i, h, k = 0;
    int32_t w = n == 1u ? 240 : 120, high = n > 2u ? STAGE_H / 2 : STAGE_H;
    if (in != ui.there)
        lcd_fill(0, HEADER_H, 240, STAGE_H, C_BACK);
    for (i = 0; i < SOCKETS; i++) {
        const set_t *b = &set[i];
        face_t f;
        if (!(in >> i & 1u))
            continue;
        memset(&f, 0, sizeof f);
        f.down = b->s.down;
        f.loud = b->loud;
        for (h = 0; h < HALVES; h++) {
            uint32_t ms = now - b->at[h], held = b->s.down >> h & 1u ? 28u : 0u, glow = b->hits[h] && ms < FADE_MS ? 64u - 64u * ms / FADE_MS : 0u;
            f.glow[h] = (uint8_t)(glow > held ? glow : held);
            f.hits[h] = b->hits[h];
        }
        if (in != ui.there || memcmp(&f, &face[i], sizeof f)) {
            STRIPS(w, high) {
                draw_set(w, high, &f, i);
                blit((k & 1u) * 120u, HEADER_H + (k >> 1) * (STAGE_H / 2));
            }
            face[i] = f;
        }
        k++;
    }
}

static void draw_words(void)                            /* no bongos: what is there instead */
{
    uint32_t id = plat_usb_host_id();
    const char *a, *b = "";
    if (!ui.host) {
        a = ui.computer ? "AT A COMPUTER" : "LOOKING FOR A COMPUTER";
    } else if (ui.refused) {
        a = ui.refused == USBH_MSG_LOW ? "TOO SLOW FOR THE FM-1" : ui.refused == USBH_MSG_MIDI ? "THAT IS A MIDI DEVICE" : "NO GAME CONTROLLER";
    } else if (plat_usb_host_state() != USBH_CONNECTED) {
        a = "PLUG IN THE ADAPTER";
        b = "IT NEEDS ITS OWN 5 V";
    } else if (id && id != ADAPTER) {
        a = "NOT THE ADAPTER";
        b = plat_usb_host_name();
    } else {
        a = "NO BONGOS IN IT";
        b = ui.rate ? "" : "NOTHING COMES FROM IT";
    }
    if (!ui.there && a == ui.told[0] && b == ui.told[1])
        return;
    ui.told[0] = a;
    ui.told[1] = b;
    STRIPS(240, STAGE_H) {
        text_mid(120, STAGE_H / 2 - 24, &FONT_B, a, C_TEXT);
        text_mid(120, STAGE_H / 2, &FONT_XS, b, C_SOFT);
        text_mid(120, STAGE_H / 2 + 36, &FONT_XS, "THE FIRST 4 WHITE KEYS PLAY TOO", C_SOFT);
        blit(0, HEADER_H);
    }
}

static void draw_header(void)                           /* the chord, and where in the 15 minutes */
{
    const uint32_t t = (uint32_t)ui.piece.seconds;
    char say[8], *end = number(say, t / 60u);
    *end++ = ':';
    *end++ = (char)('0' + t % 60u / 10u);
    number(end, t % 10u);
    STRIPS(240, HEADER_H) {
        text(8, 8, &FONT_B, !ui.piece.going ? "STOPPED" : ui.piece.chord < 0 ? APP_NAME : CHORD_NAME[ui.piece.chord], ui.piece.going ? C_TEXT : C_SOFT);
        text(232 - text_w(&FONT_B, say), 8, &FONT_B, say, C_SOFT);
        blit(0, 0);
    }
}

#define PULL_X 62
#define PULL_W 116
static int32_t pull_x(void) { return PULL_X + (int32_t)((ui.piece.pull + 1.0f) * 0.5f * (PULL_W - 8) + 0.5f); }

static void draw_foot(int supply, int bars)   /* where the strikes pull; the power and the load; what SEL does, and the reports: the adapter sends 500 a second */
{
    char t[20];
    int i;
    STRIPS(240, FOOT_H) {
        text(8, 4, &FONT_XS, "B MINOR", C_SOFT);
        text(232 - text_w(&FONT_XS, "D MAJOR"), 4, &FONT_XS, "D MAJOR", C_SOFT);
        rect(PULL_X, 8, PULL_W, 4, C_DARK);
        rect(pull_x(), 4, 8, 12, C_LIT);
        text(8, 24, &FONT_B, "5 V", C_TEXT);
        text(8 + text_w(&FONT_B, "5 V "), 24, &FONT_B, supply < 0 ? "?" : supply ? "YES" : "NO", supply < 0 ? C_SOFT : supply ? C_GOOD : C_BAD);
        put(number(t, ui.load), sound.limit < NOTES ? "% BUSY, FEWER NOTES" : "% BUSY");
        text(92, 26, &FONT_XS, t, ui.load > 90u ? C_BAD : C_SOFT);
        if (sound.limit == NOTES) {
            rect(198, 25, 32, 15, supply == 2 ? C_GOOD : C_SOFT);   /* the battery; green: it is being charged */
            rect(200, 27, 28, 11, C_BACK);
            rect(230, 29, 2, 7, supply == 2 ? C_GOOD : C_SOFT);
            for (i = 0; i < 3 && i < bars; i++)
                rect(202 + 9 * i, 29, 7, 7, C_SOFT);
        }
        if (ui.say_until) {
            i = text(8, 47, &FONT_XS, ui.say[0], C_TEXT);
            text(i + 6, 47, &FONT_XS, ui.say[1], C_TEXT);
        } else {
            text(8, 47, &FONT_XS, ui.host ? "SEL: TO THE COMPUTER" : "SEL: TO THE BONGOS", C_SOFT);
            if (plat_usb_host_state() == USBH_CONNECTED) {
                put(number(t, ui.rate), " / S");
                text(232 - text_w(&FONT_XS, t), 47, &FONT_XS, t, C_SOFT);
            }
        }
        blit(0, HEADER_H + STAGE_H);
    }
}

static void draw(void)
{
    uint32_t now = plat_ms(), in = sets_in(), head, foot;
    int supply = plat_battery_charging(), bars = plat_battery();
    if (ui.all)
        ui.there = ~0u, ui.told[0] = 0;
    if (ui.say_until && (int32_t)(now - ui.say_until) >= 0)
        ui.say_until = 0;
    piece_state(&ui.piece);
    if (ui.all || now - ui.looked >= 1000u) {
        ui.looked = now;
        ui.load = plat_cpu_pct();
    }
    head = (uint32_t)ui.piece.seconds | (uint32_t)(ui.piece.chord + 1) << 12 | (uint32_t)ui.piece.going << 16;
    foot = (uint32_t)plat_usb_host_state() | (uint32_t)(supply + 1) << 3 | (uint32_t)(bars + 1) << 5 | (uint32_t)ui.host << 8 | (uint32_t)(ui.say_until != 0u) << 9 |
           (uint32_t)(sound.limit < NOTES) << 10 | (uint32_t)pull_x() << 11;
    if (ui.all || head != ui.head)
        draw_header();
    if (ui.all || foot != ui.foot || ui.load != ui.numbers[0] || ui.rate != ui.numbers[1])
        draw_foot(supply, bars);
    if (in)
        draw_sets(in, now);
    else
        draw_words();
    ui.there = in;
    ui.head = head;
    ui.foot = foot;
    ui.numbers[0] = ui.load;
    ui.numbers[1] = ui.rate;
    ui.all = 0;
}

/* ---- the sound ---- */
static struct { float gain; uint32_t calm, going; } out;

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    static float l[BLOCK], r[BLOCK];
    const float goal = (float)master_q12 * (FULL / 4096.0f);
    uint32_t k, i;
    for (k = 0; k + BLOCK <= n; k += BLOCK, lr += 2u * BLOCK) {
        if (!piece_render(l, r)) {
            memset(lr, 0, 2u * BLOCK * sizeof *lr);
            continue;
        }
        for (i = 0; i < BLOCK; i++) {
            out.gain += (goal - out.gain) * GLIDE;
            lr[2u * i] = (int32_t)(l[i] * out.gain);
            lr[2u * i + 1u] = (int32_t)(r[i] * out.gain);
        }
    }
    out.going = out.going > n ? out.going - n : 0u;
    if ((out.calm += n) >= RATE) {                      /* a second has gone by without app_overload */
        out.calm = 0;
        if (sound.limit < NOTES && plat_cpu_pct() < UP_BELOW)
            sound.limit++;
    }
}
void app_overload(void)                                 /* the render took over 90 % of its time: fewer notes, the faintest go first */
{
    const uint32_t least = plat_cpu2_on() ? LEAST : LEAST_ALONE, now = sound.limit < sound.live ? sound.limit : sound.live;
    out.calm = 0;
    overloads++;
    if (out.going)
        return;
    out.going = GONE;
    if (sound.limit > least)
        sound.limit = (uint8_t)(now > least + DOWN ? now - DOWN : least);
}

/* ---- what the platform calls ---- */
void app_init(void)
{
    (void)plat_cpu2_set(1);                             /* (without the second core the first does it all: sound.c) */
    piece_begin();
    piece_take(TAKE_GO, 1, 0);                          /* by itself, for an installation */
}
void app_panic(void) {}
void app_ui_init(void)
{
    ui.alone = ui.second = plat_ms();
    ui.all = 1;
    draw();
}
void app_frame(void)
{
    input();
    draw();
}
void app_input_only(void) { input(); }
void app_say(const char *a, const char *b)
{
    uint32_t i;
    for (i = 0; i < sizeof ui.say[0] - 1u && a && a[i]; i++)
        ui.say[0][i] = a[i];
    ui.say[0][i] = 0;
    for (i = 0; i < sizeof ui.say[1] - 1u && b && b[i]; i++)
        ui.say[1][i] = b[i];
    ui.say[1][i] = 0;
    ui.say_until = (plat_ms() + 1500u) | 1u;
    ui.all = 1;
}

#ifdef PLAT_HOST                                        /* the simulator's "expect" */
int app_expect(const char *what, int *got)              /* sets, host, rate, lit, those of the piece; hitN.H, downN, holdsN of set N, 1..4, half H, 0..3 */
{
    unsigned n, h;
    if (!strcmp(what, "sets"))
        *got = __builtin_popcount(sets_in());
    else if (!strcmp(what, "host"))
        *got = ui.host;
    else if (!strcmp(what, "rate"))
        *got = (int)ui.rate;
    else if (!strcmp(what, "going"))
        *got = ui.piece.going;
    else if (!strcmp(what, "chord"))
        *got = ui.piece.chord;
    else if (!strcmp(what, "seconds"))
        *got = (int)ui.piece.seconds;
    else if (!strcmp(what, "pull"))                     /* -100 B minor .. 100 D major */
        *got = (int)(100.0f * ui.piece.pull);
    else if (!strcmp(what, "runs")) {                   /* voices that play a run */
        for (*got = 0, n = 0; n < VOICES; n++)
            *got += score.runs[n].on;
    } else if (!strcmp(what, "heard"))                  /* was anything loud since the last time? */
        *got = ui.piece.loud > 0.001f;
    else if (!strcmp(what, "live"))
        *got = sound.live;
    else if (!strcmp(what, "limit"))
        *got = sound.limit;
    else if (!strcmp(what, "after_overload")) {
        app_overload();
        *got = sound.limit;
    } else if (!strcmp(what, "lit"))
        *got = (int)ui.keys;
    else if (sscanf(what, "hit%1u.%1u", &n, &h) == 2 && n - 1u < SOCKETS && h < HALVES)
        *got = (int)set[n - 1u].hits[h];
    else if (sscanf(what, "down%1u", &n) == 1 && n - 1u < SOCKETS)
        *got = set[n - 1u].s.down;
    else if (sscanf(what, "holds%1u", &n) == 1 && n - 1u < SOCKETS)
        *got = set[n - 1u].s.holds;
    else
        return 0;
    return 1;
}
void app_host_reboot(void)
{
    memset(&ui, 0, sizeof ui);
    memset(set, 0, sizeof set);
    memset(&out, 0, sizeof out);
    piece_begin();
    piece_take(TAKE_GO, 1, 0);
}
#endif
