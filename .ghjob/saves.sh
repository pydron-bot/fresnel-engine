set -o pipefail
bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 900 node scripts/rprobe.mjs menu webgpu || echo FAILED menu webgpu
timeout 900 node scripts/rprobe.mjs road webgpu || echo FAILED road webgpu
timeout 900 node scripts/rprobe.mjs menu-fresh webgpu || echo FAILED menu-fresh webgpu
