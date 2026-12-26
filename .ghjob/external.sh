set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
T=30
run lib npm run build
run external npm run test:external -- --out=/tmp/scratch/ext
run storm npm run build:storm-rescue
run site npm run build:site
run smoke-webgpu npm run test:smoke -- --backend=webgpu --seconds=6 --viewport=640x360 --shots=/tmp/scratch/sm
exit $code
