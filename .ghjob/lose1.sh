set -o pipefail
bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 900 node scripts/rprobe.mjs lose-preparing webgpu || echo FAILED lose-preparing webgpu
timeout 900 node scripts/rprobe.mjs lose-ready webgpu || echo FAILED lose-ready webgpu
timeout 900 node scripts/rprobe.mjs lose-over webgpu || echo FAILED lose-over webgpu
timeout 900 node scripts/rprobe.mjs lose-passage webgpu || echo FAILED lose-passage webgpu
