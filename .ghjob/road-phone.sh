set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
T=70
run road-webgpu npm run test:curbside:travel -- --size=320x180 --own --share=0.05 --route=city,lowkey,city
run map-webgpu npm run test:curbside:travel -- --size=320x180 --own --save --menu --route=city,lowkey,city
run road-then-map npm run test:curbside:travel -- --size=320x180 --own --menu --picked=0.3 --route=city,sterling
run road-webgl npm run test:curbside:travel -- --size=320x180 --backend=webgl --route=city,lowkey --timeout=600 --lose --own --share=0.05
exit $code
