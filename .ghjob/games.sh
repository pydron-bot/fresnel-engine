set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
T=30
run site npm run build:site
run smoke-webgl npm run test:smoke -- --backend=webgl --seconds=6 --viewport=640x360 --shots=/tmp/scratch/sm
TETHER_DIST=dist-demo/tether run tether-phone npm run test:tether:phone -- --backend=webgl
CURBSIDE_DIST=dist-demo/curbside run phone-a npm run test:curbside:phone -- --backend=webgl --only=turned-while-loading,thumbs,report,rotation,background,loss
CURBSIDE_DIST=dist-demo/curbside run phone-b npm run test:curbside:phone -- --backend=webgpu --only=title
run landmarks npm run test:curbside:landmarks
run campaign npm run test:curbside:campaign
run sound npm run test:curbside:sound
run showcase npm run test:showcase
exit $code
