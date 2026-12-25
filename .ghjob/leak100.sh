bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 1500 node scripts/rprobe.mjs leak100 webgpu || echo FAILED leak100 webgpu
