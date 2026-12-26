set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
T=120
run rest npm run test:visual -- --backend=webgpu --skip=curbside-city-high,curbside-northridge-high
run city npm run test:visual -- --backend=webgpu --only=curbside-city-high
run northridge npm run test:visual -- --backend=webgpu --only=curbside-northridge-high
exit $code
