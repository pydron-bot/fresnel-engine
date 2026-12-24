mkdir -p /tmp/scratch/compat/shots; sed -i "s#W + '../../../node_modules#W + 'node_modules#" /tmp/scratch/compat/browser2.mjs
timeout 1700 node /tmp/scratch/compat/browser2.mjs 'curbside webgpu' > /tmp/scratch/compat/cur-webgpu.log 2>&1; c=$?; echo "exit $c" >> /tmp/scratch/compat/cur-webgpu.log; tail -60 /tmp/scratch/compat/cur-webgpu.log; exit $c
