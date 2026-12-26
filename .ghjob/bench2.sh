set -o pipefail; r=0; npm run build:site 2>&1 | tail -2 || exit 1
node scripts/bench.mjs --page=curbside-city --query=map=city --backend=webgpu --load-builds=500 --load-pipelines=335 --tiers=high --scenarios=idle,combat,chase --quick --ci --budget=0 --viewport=640x360 2>&1 | tail -25 || r=1
node scripts/bench.mjs --page=curbside-city --query=map=northridge --backend=webgl --load-builds=530 --load-pipelines=330 --tiers=high --scenarios=idle,combat,chase --quick --ci --budget=0 --viewport=640x360 2>&1 | tail -25 || r=1
exit $r
