set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run site npm run build:site
T=40
run towns npm run test:curbside:travel -- --size=320x180 --own --quality=high --menu --timeout=600 --route=city,lowkey,northridge
run palmera-road npm run test:curbside:travel -- --size=320x180 --own --share=0.05 --route=lowkey,palmera,lowkey
run turnback npm run test:curbside:travel -- --size=320x180 --own --save --turnback=0.4 --laps=2 --route=city,lowkey,city
exit $code
