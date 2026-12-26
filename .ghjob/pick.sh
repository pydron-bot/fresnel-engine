set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-420; }
run site npm run build:site
T=60
run low-webgpu npm run test:curbside:travel -- --size=320x180 --own --quality=high --menu --settings=low --timeout=600 --route=city,lowkey,city
run back-webgpu npm run test:curbside:travel -- --size=320x180 --own --quality=high --menu --settings=low,high --timeout=600 --route=city,lowkey
run low-webgl npm run test:curbside:travel -- --size=320x180 --backend=webgl --own --quality=high --menu --settings=low --timeout=600 --route=city,lowkey
exit $code
