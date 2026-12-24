set -u
S=/tmp/scratch
D=$S/loadprof
export REPO=$PWD PROF_OUT=$D/dist/
grep -m1 "model name" /proc/cpuinfo; nproc
cp $D/vite.prof.config.ts ./vite.prof.config.ts
t=$(date +%s); npx vite build -c vite.prof.config.ts > $D/build.out 2>&1 || { tail -30 $D/build.out; exit 1; }
echo "build $(( $(date +%s) - t )) s"; ls -la $D/dist/assets/*.js | awk '{print $5,$9}'
probe1() { timeout 1000 node $D/probe.mjs --dist=$D/dist --backend=$B --map=$M "$@" || echo "RUN FAILED $?"; }
run() { probe1 "$@"; }
M=northridge
B=webgpu; run --mode=plain
B=webgl; run --mode=plain
B=webgl; run --mode=plain --parallel
B=webgpu; run --mode=profile --texts=$D/webgpu-northridge.texts --out=$D/2-webgpu-northridge.gz
B=webgl; run --mode=profile --texts=$D/webgl-northridge.texts --out=$D/2-webgl-northridge.gz
B=webgpu; run --mode=profile --whatif --out=$D/2-webgpu-northridge-whatif.gz
B=webgl; run --mode=profile --whatif --parallel --out=$D/2-webgl-northridge-whatif.gz
node $D/names.mjs $D/dist $D/*.gz
for f in $D/*.texts; do xz -9e -T1 --lzma2=dict=512MiB $f; done; ls -la $D
for f in $D/*.gz $D/*.xz; do echo "@@@ b64 $(basename $f) $(stat -c %s $f)"; base64 -w 4000 $f; echo "@@@ b64end"; done
