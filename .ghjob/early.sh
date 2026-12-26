set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-420; }
run site npm run build:site
T=150
run set-a node /tmp/scratch/rc80/rev-gov/set.mjs early0,early100,early250,triplate webgpu
run set-b node /tmp/scratch/rc80/rev-gov/set.mjs early0,plain webgl
export LENS_CACHE=/tmp/lc
T=40
run flares-webgl timeout 1500 node scripts/lens-flares.mjs city
run flares-webgpu timeout 1500 node scripts/lens-flares.mjs city --webgpu
exit $code
