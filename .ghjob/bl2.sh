#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }
node scripts/bench.mjs --page=curbside-city --query=map=northridge --backend=webgpu --load-builds=455 --load-pipelines=300 --tiers=high --scenarios=idle,combat,chase --quick --ci --budget=0 --viewport=640x360 2>&1 | grep -v '^  …'
exit ${PIPESTATUS[0]}
