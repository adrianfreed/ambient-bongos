# The piece on an FM-1

The ambient piece on an M-VAVE FM-1, without a computer: it plays by itself from power-on, and answers the bongos. The sound comes out of the
FM-1; MASTER is its volume.

![The app's screen in the simulator](screen.png)

At the top the chord and the time in the 15 minutes. A half that is struck lights up and counts; the bar is the set's microphone. Below, how far
the strikes pull to B minor or D major; whether the FM-1 gets 5 V through its USB socket; how busy it is; its battery; and the reports that come
in, some 400 a second while it plays.

- **The white keys** play too, and light up: four for each set, left far, left near, right far, right near. Without bongos the first four play.
- **PLAY** stops and starts it. **SELECT**'s knob goes through the 15 minutes, 15 s a click.
- **SEL** changes between the bongos and a computer.

## What is the same, and what is not

The score is the same: from the same strikes come the same notes at the same times. The sound is computed in the same way, in numbers of 32 bits
instead of 64, and stays within about -40 dB of the original as long as no note is left out. Different are:

- 48 notes of bells and runs ring at once at most, not 96; beyond that the faintest stop early. One set at four strikes a second needs about 50;
- when the FM-1 takes more than 90 % of its time, 4 of the notes that ring have to go, down to 16 at the least, and one more may ring each second after;
- the echoes and the hall are stored in 16 bits;
- the breath's noise is another noise;
- one adapter, so four sets at most.

## State, 2026-12-31

**The piece works on an FM-1.** Its screen says 70 to 80 % busy; from 90 % on it would leave notes out.
About 425 of the adapter's 500 reports a second arrive, probably because nothing reads the adapter while a block of sound is made: a strike so
short that only one report has it may be missed now and then. What was compared and counted so far was done on a computer.

The app that came before it, which showed the strikes and made no sound, **worked on an FM-1 with the adapter, through a hub with its own power
supply**. Both do full speed (12 Mbit/s); the adapter sends a report every 2 ms. The hub powers the adapter, not the FM-1: that runs on its
battery then, and the screen says "5 V NO". Not written down yet:

- how long the battery lasts, and whether an OTG adapter that takes power keeps the FM-1 powered as well;
- whether the screen says "5 V YES" at a computer, as it should.

## Build it and put it on

```bash
./get-base.sh
python3 base/tools/build.py app
```

The first fetches [fm1-base](https://github.com/charlesvestal/fm1-base), whose README says which tools the second needs. With the FM-1 at the
computer, and a Python that has mido and python-rtmidi:

```bash
python3 base/tools/fm1_install.py --info
python3 base/tools/fm1_install.py app/build/bongos.fwsc
```

`--info` says what is on it now. Keep that firmware's `.fwsc`: installing it again is the way back.

## Use it

1. Set the adapter's switch to PC.
2. The FM-1 gives no 5 V, so between the two goes a hub with its own power supply: that is what has worked. An OTG adapter that takes power as
   well should do too, but has not been tried. Some hubs may stay off until 5 V come from the FM-1's side.
3. Three seconds without a computer, and the FM-1 looks for the adapter by itself.

What SEL chose stays so. Switched off and on at a computer that is awake, the FM-1 is the computer's.

If it does not do that:

- AT A COMPUTER, though there is none: press SEL.
- The adapter is in, and it is not found: press SEL twice.
- SEL does nothing: the FM-1 is still asking a device that does not answer. Press it again after some seconds.
- Far fewer than 400 reports a second: some get lost, and strikes with them.

## How busy it is

```bash
python3 load.py 30
```

asks an FM-1 at the computer once a second: its load, how many notes ring and may ring, whether the second core is at work, and how often a block took
more than 90 % of its time.

## Check it

```bash
python3 test/test_app.py
node test/test_piece.mjs
python3 test/broken.py
```

The first compares its reader with `bongos.py`'s, plays recordings to the app in fm1-base's simulator, and runs felucca-bsp's test of the USB host;
the second plays the same strikes to the piece here and to the one in `../piece`, and compares every note and the sound; the third breaks them in
46 places, each of which one of the others has to notice.

The scripts in `estimate/` came first: how much memory the piece needs, and how many notes ring at once.

All of it is MIT like the rest here, but for `base-hid.patch`, which is under the Mozilla Public License 2.0, like the files it changes.
