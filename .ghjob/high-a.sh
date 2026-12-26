set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
T=50
H="--tiers=high --quick --ci --budget=0 --viewport=640x360"
run high-webgpu-city node scripts/bench.mjs --page=curbside-city --query=map=city --backend=webgpu --load-builds=500 --load-pipelines=335 --scenarios=idle,combat,chase $H
run high-webgpu-northridge node scripts/bench.mjs --page=curbside-city --query=map=northridge --backend=webgpu --load-builds=455 --load-pipelines=300 --scenarios=idle,combat,chase $H
run high-webgpu-blackout node scripts/bench.mjs --page=curbside-city --query=mission=lightsout --backend=webgpu --scenarios=night $H
run webgpu-reused node scripts/bench.mjs --page=curbside-city --query='map=city&instanceTwins=check' --backend=webgpu --scenarios=idle $H
run flares npm run test:curbside:flares
exit $code
