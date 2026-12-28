#!/bin/sh
# Ambient bongos start by themselves on this Mac, whenever you log in, and once now: the reader, the page in Chrome, and the sound.
#   ./install-mac.sh [options of bongos.py]       for example: ./install-mac.sh --volume 60 --osc 127.0.0.1:9999
#   ./install-mac.sh --remove        they stop, and no longer start by themselves
# It copies the program to ~/Library/Application Support/ambient-bongos: what starts at login may not read ~/Documents. Run it again after a change.
# Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
name=io.github.adrianfreed.ambient-bongos
to="$HOME/Library/Application Support/ambient-bongos"
list="$HOME/Library/LaunchAgents/$name.plist"

halt() {                                                       # and its Chrome with it
  launchctl bootout "gui/$(id -u)/$name" 2>/dev/null || true
  tries=0
  while launchctl print "gui/$(id -u)/$name" >/dev/null 2>&1; do
    tries=$((tries + 1)); [ $tries -lt 30 ] || { echo "The one that is running does not end."; exit 1; }; sleep 1
  done
}

if [ "${1:-}" = --remove ]; then
  halt
  if [ -f "$list" ]; then mv "$list" "$to/"; fi
  echo "Stopped. It no longer starts by itself. What is left of it, for the Trash if you like: $to"
  exit
fi

python=$(command -v python3) || { echo "It needs python3: xcode-select --install"; exit 1; }
"$python" "$here/bongos.py" --open "$@" --port 0 --try         # it says so if it cannot start like this, before the one that is running is ended
halt
mkdir -p "$to/program" "$HOME/Library/LaunchAgents"
cp -R "$here/bongos.py" "$here/piece" "$here/page" "$to/program/"
"$python" "$to/program/bongos.py" --open "$@" --try            # and whether its port is free
"$python" - "$list" "$name" "$to" "$python" "$@" <<'PY'
import plistlib
import sys
where, name, to, python, *more = sys.argv[1:]
with open(where, 'wb') as f:
    plistlib.dump({'Label': name, 'ProgramArguments': [python, to + '/program/bongos.py', '--open', *more], 'RunAtLoad': True, 'KeepAlive': {'SuccessfulExit': False},
                   'ProcessType': 'Interactive', 'ThrottleInterval': 10, 'ExitTimeOut': 20, 'StandardErrorPath': to + '/log.txt'}, f)
PY
launchctl bootstrap "gui/$(id -u)" "$list"
echo "It is starting, and will by itself from now on, at every login. What it says: $to/log.txt"
echo "To have no login to type: System Settings, Users & Groups, Automatically log in as. That needs FileVault to be off."
