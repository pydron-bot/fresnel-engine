set -o pipefail; r=0; npm run build:site 2>&1 | tail -2 || exit 1
node scripts/bench.mjs --page=curbside-city --backend=webgpu --tiers=phone --scenarios=idle,combat,chase,fpview,hoodview,chaseview,fpboom,eventview --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=640x360 2>&1 | tail -40 || r=1
node scripts/bench.mjs --page=curbside-city --backend=webgl --tiers=phone --scenarios=idle,combat,chase,fpview,hoodview,chaseview,fpboom,eventview --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=640x360 2>&1 | tail -40 || r=1
exit $r
