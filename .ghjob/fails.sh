bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 700 node scripts/rprobe.mjs fail-road webgpu || echo FAILED fail-road webgpu
timeout 700 node scripts/rprobe.mjs fail-menu webgpu || echo FAILED fail-menu webgpu
timeout 700 node scripts/rprobe.mjs fail-road-always webgpu || echo FAILED fail-road-always webgpu
