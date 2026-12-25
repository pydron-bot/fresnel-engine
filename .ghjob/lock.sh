set -o pipefail
bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 900 node scripts/rprobe.mjs lock webgpu || echo FAILED lock webgpu
timeout 900 node scripts/rprobe.mjs lock webgl || echo FAILED lock webgl
timeout 900 node scripts/rprobe.mjs road webgl || echo FAILED road webgl
