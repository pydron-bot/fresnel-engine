set -o pipefail
bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 900 node scripts/rprobe.mjs lose-preparing webgl || echo FAILED lose-preparing webgl
timeout 900 node scripts/rprobe.mjs lose-over webgl || echo FAILED lose-over webgl
timeout 900 node scripts/rprobe.mjs lose-passage webgl || echo FAILED lose-passage webgl
