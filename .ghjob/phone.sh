set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
P="--tiers=phone --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=640x360"
S=idle,combat,chase,fpview,hoodview,chaseview,fpboom,eventview
T=60
run phone-webgpu node scripts/bench.mjs --page=curbside-city --backend=webgpu --scenarios=$S $P
run phone-webgl node scripts/bench.mjs --page=curbside-city --backend=webgl --scenarios=$S $P
run phone-blackout node scripts/bench.mjs --page=curbside-city --query=mission=lightsout --backend=webgl --scenarios=night $P
run palmera npm run test:curbside:palmera -- --events
run detail npm run test:curbside:detail
run touch npm run test:curbside:touch
run press1 npm run test:curbside:press -- --only hud --sizes owner,home
run press2 npm run test:curbside:press -- --only menus --sizes owner
exit $code
