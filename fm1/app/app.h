/* The bongos on an M-VAVE FM-1: plays the ambient piece of ../../piece with them, and shows what they do.
 * This is the app's half of the contract with fm1-base (../base/include/plat.h).
 * Copyright (c) 2026 Adrian Freed. MIT licence, see ../../LICENSE. */
#pragma once
#include <stdint.h>
#include "plat.h"

#define APP_NAME "BONGOS"
#define APP_SPLASH_RGB RGB(255, 176, 69)
#define APP_BLOCK 128u                                  /* half of what is usual: nothing reads the adapter while a block is made, and it reports every 2 ms */
#define APP_USB_HOST_NAME                               /* what the device calls itself */
#define APP_USB_HOST_HID                                /* ../base-hid.patch: the adapter is a game controller */
#define APP_CANVAS_PX (240u * 48u)                      /* a third of what is usual: the echoes and the hall need the memory */
#define APP_OVERLOAD                                    /* app_overload: fewer notes */
#define APP_BATTERY_RAW                                 /* plat_battery_charging: is 5 V coming in? */

enum { OBJ_PANEL, OBJ_NOBJ };                           /* nothing is saved but the panel's calibration, which every fm1-base app has here */
#define APP_STORE_MAP {0xDC000u}

void app_init(void);
void app_render(int32_t *lr, uint32_t n, uint32_t master_q12);
void app_overload(void);
void app_panic(void);
void app_ui_init(void);
void app_frame(void);
void app_input_only(void);
void app_say(const char *a, const char *b);

#define APP_HOST_EXPECT                                 /* the simulator's checks: app.c, app_expect */
int app_expect(const char *what, int *got);
#define APP_HOST_REBOOT
void app_host_reboot(void);
