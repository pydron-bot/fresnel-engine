set -o pipefail; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; "$@" > /tmp/scratch/out/$n.log 2>&1; echo "=== $n exit $? $((SECONDS-t))s"; tail -n ${T:-60} /tmp/scratch/out/$n.log | cut -c1-420; }
run site npm run build:site
T=400
run set-a node /tmp/scratch/rc80/rev-gov/set.mjs back,trip,plain webgpu
run set-b node /tmp/scratch/rc80/rev-gov/set.mjs loss,frozen webgpu
run set-c node /tmp/scratch/rc80/rev-gov/set.mjs loss,back webgl
exit 0
