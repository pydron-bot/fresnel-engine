set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
T=50
H="--tiers=high --quick --ci --budget=0 --viewport=640x360"
run high-webgl-city node scripts/bench.mjs --page=curbside-city --query=map=city --backend=webgl --load-builds=545 --load-pipelines=345 --scenarios=idle,combat,chase $H
run high-webgl-northridge node scripts/bench.mjs --page=curbside-city --query=map=northridge --backend=webgl --load-builds=530 --load-pipelines=330 --scenarios=idle,combat,chase $H
run webgl-reused node scripts/bench.mjs --page=curbside-city --query='map=city&instanceTwins=check' --backend=webgl --scenarios=idle $H
run screens npm run test:curbside:screens
exit $code
