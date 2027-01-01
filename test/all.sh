#!/bin/sh
# Every check that needs neither a browser nor bongos, half a minute:  sh test/all.sh
# Besides: test/page.mjs, the page in a browser; test/uhid.py, a made-up adapter for a real Linux; test/long.mjs, hours of it; test/broken.py, whether
# these checks notice when something is broken; fm1/test, the FM-1's. Copyright (c) 2026 Adrian Freed. MIT licence, see LICENSE.
cd "$(dirname "$0")/.." || exit 1
bad=0
node --test test/score.test.mjs test/sound.test.mjs || bad=1
for name in reader install play; do python3 "test/test_$name.py" || bad=1; done
[ $bad = 0 ] && echo "all of it is as it should be"
exit $bad
