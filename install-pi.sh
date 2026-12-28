#!/bin/sh
# Ambient bongos start by themselves on a Raspberry Pi, or another Debian, when it gets power, without a screen or anyone logging in; and once now.
#   ./install-pi.sh [options of bongos.py after --play]       for example: ./install-pi.sh plughw:CARD=Device --volume 60
#   ./install-pi.sh --remove        they stop, and no longer start by themselves
# Run it as the user it is to run as, not as root; it asks for sudo. It copies the program to ~/.local/share/ambient-bongos: run it again after a change.
# Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
to="$HOME/.local/share/ambient-bongos"
unit="$HOME/.config/systemd/user/ambient-bongos.service"
rule=/etc/udev/rules.d/70-ambient-bongos.rules
me=$(id -un)
XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
export XDG_RUNTIME_DIR
[ "$(id -u)" != 0 ] || { echo "Run it as the user it is to run as, without sudo."; exit 1; }

if [ "${1:-}" = --remove ]; then
  systemctl --user disable --now ambient-bongos
  echo "Stopped. It no longer starts by itself. What is left of it: $to, $unit, $rule;"
  echo "that your services run without a login, which ends with: sudo loginctl disable-linger $me"
  echo "and, if you were not in it before, that you are in the group audio: sudo gpasswd -d $me audio"
  exit
fi

for program in python3 node aplay; do
  command -v $program >/dev/null || { sudo apt-get update; sudo apt-get install -y python3 nodejs alsa-utils; break; }
done
[ "$(node -p 'parseInt(process.versions.node)')" -ge 18 ] || { echo "It needs node 18 or later; this is $(node --version)."; exit 1; }
python3 "$here/bongos.py" --play "$@" --port 0 --try                   # it says so if it cannot start like this, before the one that is running is ended

sudo loginctl enable-linger "$me"                                      # it starts with the Pi, not with a login
tries=0
until [ -e "$XDG_RUNTIME_DIR/bus" ] || [ $tries -ge 20 ]; do tries=$((tries + 1)); sleep 1; done
systemctl --user stop ambient-bongos 2>/dev/null || true
mkdir -p "$to" "$(dirname "$unit")"
cp -R "$here/bongos.py" "$here/package.json" "$here/piece" "$here/page" "$to/"         # package.json: without it, node 18 cannot read piece/
python3 "$to/bongos.py" --play "$@" --try                              # and whether its port is free

# everybody may read the adapter
echo 'KERNEL=="hidraw*", KERNELS=="0003:0079:1846.*", MODE="0444"' | sudo tee "$rule" >/dev/null
sudo udevadm control --reload
sudo udevadm trigger --subsystem-match=hidraw
id -nG | grep -qw audio || {
  sudo usermod -aG audio "$me"
  echo "You were not in the group audio, which may use the sound card. You are from the next start of the Pi on, and until then it is silent: sudo reboot"
}

more=
for word in "$@"; do more="$more \"$word\""; done
cat >"$unit" <<U
[Unit]
Description=Ambient bongos

[Service]
Environment="PATH=$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin"
ExecStart=/usr/bin/python3 "$to/bongos.py" --play$more
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
U
systemctl --user daemon-reload
systemctl --user enable ambient-bongos
systemctl --user restart ambient-bongos
echo "It is starting, and will by itself from now on. What it says: journalctl --user-unit ambient-bongos -f"
echo "The wrong loudspeaker? aplay -L lists them; then ./install-pi.sh plughw:CARD=..."
