mkdir -p /tmp/scratch/compat/shots; sed -i "s#W + '../../../node_modules#W + 'node_modules#" /tmp/scratch/compat/browser2.mjs
timeout 1700 node /tmp/scratch/compat/browser2.mjs 'curbside webgpu' > /tmp/scratch/out.log 2>&1; c=$?; tail -60 /tmp/scratch/out.log; grep -q FAIL /tmp/scratch/out.log && exit 1; exit $c
