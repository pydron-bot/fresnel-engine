mkdir -p /tmp/scratch/s; npm run build:site > /tmp/scratch/s/build.log 2>&1 || { tail -20 /tmp/scratch/s/build.log; exit 9; }
timeout 1500 node /tmp/scratch/ghjob-jobs/streets2/streets2.mjs northridge webgpu 12 night 2>&1 | tail -80; exit ${PIPESTATUS[0]}
