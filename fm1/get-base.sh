#!/bin/sh
# Fetches what the FM-1 app stands on into fm1/base: fm1-base and, inside it, felucca-bsp (both MPL-2.0), at the versions the app was written
# for, and adds game controllers to their USB host (base-hid.patch).
#
#   ./get-base.sh                    from GitHub
#   ./get-base.sh FM1-BASE BSP       from git repositories on this computer; they are only read
#
# Copyright (c) 2026 Adrian Freed. MIT licence, see ../LICENSE.
set -eu
cd "$(dirname "$0")"
BASE=e635cda7a27e30d6d20876a5ae2eefac511e4705
BSP=e8258822aea502324422b74e9984f8bfce76ac35
for d in base base.new; do
    [ ! -e $d ] || { echo "fm1/$d is there already. Move it away first." >&2; exit 1; }
done
get() {                                                 # get FROM TO COMMIT
    git -c advice.detachedHead=false clone -q --no-checkout "$1" "$2"
    git -C "$2" -c advice.detachedHead=false checkout -q "$3"
}
get "${1:-https://github.com/charlesvestal/fm1-base}" base.new $BASE
rmdir base.new/bsp                                      # its submodule, fetched here by itself so that it can come from this computer too
get "${2:-https://github.com/hugelton/felucca-bsp}" base.new/bsp $BSP
patch -s -p1 -d base.new < base-hid.patch
mv base.new base
echo "fm1/base is ready"
