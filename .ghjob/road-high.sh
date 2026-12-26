set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
T=70
run road-high-webgpu npm run test:curbside:travel -- --size=320x180 --own --quality=high --timeout=800 --route=city,lowkey
run map-high-webgpu npm run test:curbside:travel -- --size=320x180 --own --quality=high --menu --timeout=800 --route=city,lowkey,northridge
run map-high-webgl npm run test:curbside:travel -- --size=320x180 --backend=webgl --own --quality=high --menu --timeout=800 --route=city,lowkey
exit $code
