bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 1500 node scripts/rprobe.mjs leak40 webgpu || echo FAILED leak40 webgpu
