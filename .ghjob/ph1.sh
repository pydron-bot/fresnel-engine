#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || exit 1
node scripts/bench.mjs --page=curbside-city --backend=webgpu --tiers=phone --scenarios=idle,combat,chase,fpview,hoodview,chaseview,fpboom,eventview --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=640x360 2>&1 | grep -v '^  …'
exit ${PIPESTATUS[0]}
