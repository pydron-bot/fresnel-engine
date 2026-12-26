set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n 40 /tmp/scratch/out/$n.log | cut -c1-420; }
export LENS_CACHE=/tmp/lc
run dark timeout 1800 node scripts/lens-flares.mjs city --only=lights-out --webgpu
run all timeout 3000 node scripts/lens-flares.mjs city --webgpu
exit $code
