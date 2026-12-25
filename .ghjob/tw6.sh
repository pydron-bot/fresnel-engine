#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }
rc=0
for m in sterling northpass testlake; do
  echo "== $m webgl"
  node scripts/bench.mjs --page=curbside-city --query="map=$m&instanceTwins=check" --backend=webgl --tiers=high --scenarios=idle --quick --ci --budget=0 --viewport=640x360 --timeout=1100 --out=/tmp/scratch/$m-webgl > /tmp/scratch/$m-webgl.log 2>&1; c=$?
  grep -vE '^  …' /tmp/scratch/$m-webgl.log | tail -25; echo "== $m webgl exit $c"; [ $c = 0 ] || rc=1
done
exit $rc
