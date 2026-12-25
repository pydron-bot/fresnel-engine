#!/bin/bash
# setup.sh <checkout> <dir>: build and pack the engine there, install it with the game outside, build the game into <dir>/site
set -e
W=$1; R=$2; mkdir -p $R/pack; cd $W
[ -n "$SKIPLIB" ] || npm run build > $R/lib.log 2>&1; rm -f $R/pack/*; npm pack --ignore-scripts --pack-destination $R/pack > /dev/null 2>&1
rm -rf $R/game; mkdir -p $R/game; cp -r $(ls -d $W/external/storm-rescue/* | grep -v "node_modules$\|dist$") $R/game/; cd $R/game
sed -i "s#\"fresnel-engine\": \".*\"#\"fresnel-engine\": \"file:$(ls $R/pack/*.tgz)\"#" package.json
npm install --no-audit --no-fund --prefer-offline --ignore-scripts > $R/install.log 2>&1; npm run build > $R/gamebuild.log 2>&1 || { tail -20 $R/gamebuild.log; exit 1; }
rm -rf $R/site; cp -r dist $R/site; echo "built $W"
