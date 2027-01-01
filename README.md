# Ambient bongos

An ambient piece of 15 minutes that goes round and round, and Donkey Kong bongos that play into it, one set or many. It is made for an
installation: on a Mac or a Raspberry Pi it starts by itself. 

The first installation itself was conceived and planned by Rachel Heleva for the Oakland MADE.

![The page, with four sets of bongos](docs/page.jpg)

## What it needs

- Nintendo's DK Bongos for the GameCube. Sets can be plugged in and pulled out while it plays.
- An HS-WU025 GameCube controller adapter, **with its switch set to PC**. It was $15 in late 2026 and has four sockets. A computer sees it as
  ShanWan's "Controller Adapter", USB 0079:1846, and that is the only one this program knows. If the page says "No bongos plugged in" when there
  are some, look at the switch first; its other position has not been tried. A second adapter makes room for sets 5 to 8; nobody has tried that
  yet either.
- A Mac with Python 3 and Google Chrome, or a Raspberry Pi with a loudspeaker.

## Start it

```bash
git clone https://github.com/adrianfreed/ambient-bongos
cd ambient-bongos
python3 bongos.py
```

Open <http://127.0.0.1:8090/> and press Play. Without bongos, click the drums.

## Make it start by itself

**On a Mac:**

```bash
./install-mac.sh
```

From then on, whenever you log in, the page opens in a Chrome window of its own and plays; if the window is closed, it opens again. The Mac stays
awake. So that nobody has to log in, choose a user under System Settings, Users & Groups, "Automatically log in as"; that needs FileVault to be off.

**On a Raspberry Pi** (Raspberry Pi OS made from Debian 12 or later), without a screen, and without anyone logging in:

```bash
./install-pi.sh
```

It plays on a USB sound card if there is one, also one that is plugged in later, else on the headphone socket or a sound card on the pins, else
through HDMI. On a desktop with PipeWire that has the package `pipewire-alsa`, it plays where the desktop does. `aplay -L` lists what there is,
and `./install-pi.sh plughw:CARD=NAME` takes another one. With `--anywhere` added, the page can be opened from other computers and phones on the
network, port 8090, to see what happens, to stop it and to set the volume: by anyone there, without a password. Node.js and aplay are installed
from Debian if they are missing.

`--remove` ends either of them. All options: `python3 bongos.py --help`.

## What it plays

With nobody playing, two choirs of four sing slow chords, and six bells come round, each after a time of its own. The drums share the eight
voices, as many as there are:

| Voice | At rest | With all its energy | 1 set | 2 sets | 3 sets | 4 sets |
|---|---|---|---|---|---|---|
| Bass 1 | C3–C4 | G2–E4 | 1 left | 1 left | 1 left | 1 left |
| Baritone 1 | F3–F4 | B2–G4 | 1 left | 1 right | 1 right | 1 right |
| Tenor 1 | A3–A4 | D3–C5 | 1 right | 2 left | 2 left | 2 left |
| Mezzo 1 | G4–G5 | A3–A5 | 1 right | 2 right | 2 right | 2 right |
| Bass 2 | G2–G3 | E2–C4 | 1 left | 1 left | 3 left | 3 left |
| Baritone 2 | B2–B3 | G2–F4 | 1 left | 1 right | 3 right | 3 right |
| Tenor 2 | D3–D4 | B♭2–A4 | 1 right | 2 left | 2 left | 4 left |
| Mezzo 2 | A3–A4 | A3–G5 | 1 right | 2 right | 2 right | 4 right |

- **Front or back:** the front half of a drum brings in a run of notes that goes up, the back half one that goes down, both together one that
  goes up and down.
- **Left or right:** the piece is at home in D major. Left drums pull it to B minor, its relative minor, right drums back. It uses the seven
  notes of D major and no others.
- **Energy:** more strikes, and louder ones by the set's own microphone, make a drum's run denser and wider and its singer louder and more
  open. Sound without a strike opens the singers too. The runs end within a minute of the last strike, and in two or three all is as before.
- **Tempo:** from 45 beats a minute to 75 and back in the 15 minutes.

A drum with several voices wakes them one after the other, the more the harder it is played. From a fifth set on, drums share voices.

## OSC

`python3 bongos.py --osc 127.0.0.1:9999` also sends what the bongos do to another program, by UDP, a bundle for each report, 125 a second
from each set. N counts the sets from 0.

| Address | |
|---|---|
| `/bongo/N/btn iiiii` | 1 = held down: left far, left near, right far, right near, Start |
| `/bongo/N/hit i` | a drum half has just been struck: 0–3, its place in `/btn` |
| `/bongo/N/mic i` | how loud the microphone hears it, 0–255, about 10 in a quiet room; not the sound itself |

## How it is made

`bongos.py` reads the adapter and serves the page; it needs nothing but Python. [`recordings/`](recordings/README.md) says what the adapter
sends. `piece/score.js` decides which notes when, `piece/sound.js` computes how they sound, sample by sample, in plain JavaScript: in the page
(`worklet.js`), or without one in Node.js (`play.mjs`), which is how the Raspberry Pi plays. Both files have their parameters at the top.

`sh test/all.sh` checks it, with recorded and with made-up bongos. GitHub does the same after every change, on macOS and on Debian 12 and 13
for 64-bit Arm, which Raspberry Pi OS is made from, and runs both installers, the Pi's on Ubuntu.

It was tested on the Mac. It hasn't been tested yet with two adapters at once, or on a  Raspberry Pi or linux host. What a Pi
has to do: a second of sound takes 0.30 billion instructions with nobody playing, and 0.65 billion with four sets struck 40 times a second as hard
as can be (counted on an Apple M5 with node 25; `test/render.mjs` says how).

[`fm1/`](fm1/README.md) is the piece on an M-VAVE FM-1, a small synthesizer, without a computer.

## Credits and licence

MIT, see [LICENSE](LICENSE); [three.js](https://threejs.org), in `page/vendor`, is MIT too. The bongos on the page were drawn after two photos on
Wikimedia Commons, by the [Digital Game Museum](https://commons.wikimedia.org/wiki/File:Donkey_Kong_bongos.jpg) (CC BY 2.0) and by
[Guilherme Schmitt](https://commons.wikimedia.org/wiki/File:DK_Bongos.JPG) (CC BY-SA 3.0). How the voices' mouths ring comes from the
[Csound manual](https://csound.com/docs/manual/MiscFormants.html), how high and low they go from Wikipedia's articles on the voice types.

This is not a product of Nintendo or ShanWan, nor has either anything to do with it.
