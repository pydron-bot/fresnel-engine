bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 1500 node scripts/rprobe.mjs leak40 webgl || echo FAILED leak40 webgl
