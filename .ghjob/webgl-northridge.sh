set -u
S=/tmp/scratch
D=$S/loadprof
export REPO=$PWD PROF_OUT=$D/dist/
grep -m1 "model name" /proc/cpuinfo; nproc
cp $D/vite.prof.config.ts ./vite.prof.config.ts
t=$(date +%s); npx vite build -c vite.prof.config.ts > $D/build.out 2>&1 || { tail -30 $D/build.out; exit 1; }
echo "build $(( $(date +%s) - t )) s"; ls -la $D/dist/assets/*.js | awk '{print $5,$9}'
run() { timeout 1000 node $D/probe.mjs --dist=$D/dist --backend=$B --map=$M "$@" || echo "RUN FAILED $?"; }
B=webgl; M=northridge
run --mode=plain
run --mode=profile --out=$D/webgl-northridge.gz
run --mode=plain
run --mode=plain --parallel
run --mode=profile --parallel --out=$D/webgl-northridge-par.gz
node $D/names.mjs $D/dist $D/*.gz
for f in $D/*.gz; do echo "@@@ b64 $(basename $f) $(stat -c %s $f)"; base64 -w 4000 $f; echo "@@@ b64end"; done
