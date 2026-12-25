git fetch -q --depth 1 origin main && git checkout -q -f FETCH_HEAD && git log --oneline -1
npm ci > /tmp/ci.out 2>&1 || tail /tmp/ci.out
bash /tmp/scratch/rev-travel/build.sh || exit 1
for m in "lose-old webgpu" "lose-old webgl" "lose-old webgpu"; do timeout 900 node scripts/rprobe.mjs $m || echo FAILED $m; done
