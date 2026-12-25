#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }
node scripts/bench.mjs --page=curbside-city --query=mission=lightsout --backend=webgl --tiers=phone --scenarios=night --draw-budget=165 --tri-budget=310000 --quick --ci --budget=0 --viewport=640x360 2>&1 | grep -v '^  …'
exit ${PIPESTATUS[0]}
