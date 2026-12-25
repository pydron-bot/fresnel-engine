set -o pipefail
bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 900 node scripts/rprobe.mjs lose-old webgpu || echo FAILED lose-old webgpu
timeout 900 node scripts/rprobe.mjs lose-old webgl || echo FAILED lose-old webgl
