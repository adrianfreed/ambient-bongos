# What the bongos send

Two sets of Nintendo's DK Bongos on an HS-WU025 adapter with its switch set to PC, recorded on 2026-12-27 on a Mac (macOS 26.2, IOKit). It has
four sockets, and a computer sees it as ShanWan's "Controller Adapter", USB 0079:1846. `python3 recordings/summarize.py` finds the figures below
in the recordings again (`summary.txt`).

| File | What was done |
|---|---|
| `rest.txt` | nothing, for 4 s |
| `random.txt` | 180 s of free playing; the second set comes in after 86.7 s |
| `ordered.txt` | 90 s; on each set left far, left near, right far, right near, Start, in this order; before that, in the first 1.2 s, right near and Start on the second set |

One line for each report in which something has changed: when, which socket, the ten bytes.

## The report

Ten bytes, one report for each socket, filled or not, 125 times a second.

| Byte | | With bongos, at rest | Empty socket |
|---|---|---|---|
| 0 | the socket, 1–4 | | |
| 1–2 | buttons 1–16, the lowest bit first | `00 00` | `00 00` |
| 3–6 | X, Y, Z, Rz: a controller's sticks, which bongos do not have | `02 fe fd 02` and `00 ff ff 00` | `80 80 80 80` |
| 7 | Rx | `02` and `00` | `00` |
| 8 | Ry: how loud the microphone hears it | about `0a` and `09` | `00` |
| 9 | the direction pad | `08` | `08` |

Buttons: 4 left far, 3 left near, 1 right far, 2 right near, 10 Start.

## The microphone

Byte 8 says how loud it is. The sound itself does not come across USB. In a quiet room it is about 10. A strike raises that of its own set and
hardly the other one's: it reached 129 on the set that was struck, 49 at most on the other. Around the 89 strikes in these recordings the
loudest was from 10 to 129. How hard each was struck was not recorded, nor how long the report comes after the strike.
