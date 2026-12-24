mkdir -p /tmp/scratch/compat/shots
timeout 1700 node /tmp/scratch/ghjob-jobs/compat4/browser3.mjs 'curbside webgpu' > /tmp/scratch/out.log 2>&1; c=$?; tail -60 /tmp/scratch/out.log; grep -q FAIL /tmp/scratch/out.log && exit 1; exit $c
