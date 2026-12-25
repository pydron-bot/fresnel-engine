bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 700 node scripts/rprobe.mjs meddle webgpu || echo FAILED meddle webgpu
timeout 700 node scripts/rprobe.mjs meddle webgl || echo FAILED meddle webgl
