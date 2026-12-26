set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-420; }
export LENS_CACHE=/tmp/lc HOURS=13
T=30
run br-high-webgl timeout 900 node /tmp/scratch/rc80/fix/bridge.mjs now webgl high /tmp/pics
run br-high-webgpu timeout 900 node /tmp/scratch/rc80/fix/bridge.mjs now webgpu high /tmp/pics
run br-phone-webgl timeout 900 node /tmp/scratch/rc80/fix/bridge.mjs now webgl phone /tmp/pics
run br-phone-webgpu timeout 900 node /tmp/scratch/rc80/fix/bridge.mjs now webgpu phone /tmp/pics
exit $code
