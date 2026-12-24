git apply /tmp/scratch/ghjob-jobs/title/fix.patch || exit 6
npm run -s build:curbside > /tmp/scratch/b.log 2>&1 || { tail -20 /tmp/scratch/b.log; exit 9; }
timeout 1500 node /tmp/scratch/ghjob-jobs/title/x4.mjs --backend=webgpu 2>&1 | tail -30; exit ${PIPESTATUS[0]}
