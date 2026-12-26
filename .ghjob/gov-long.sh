set -o pipefail; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; "$@" > /tmp/scratch/out/$n.log 2>&1; echo "=== $n exit $? $((SECONDS-t))s"; tail -n ${T:-60} /tmp/scratch/out/$n.log | cut -c1-420; }
python3 /tmp/scratch/rc80/rev-gov/beach.py
run build npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/scratch/cb
T=75
for m in 0 5 2 swing; do run town-L$m node scripts/rev-beach.mjs --dir=/tmp/scratch/cb --page=/index.html --gov=$m --town --dpr=0.6 --speed=24 --profile --list=10 --top=8 --slow=16 --tier=high; done
exit 0
