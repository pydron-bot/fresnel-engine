mkdir -p /tmp/scratch/compat/shots; sed -i "s#W + '../../../node_modules#W + 'node_modules#" /tmp/scratch/compat/browser2.mjs
timeout 1700 node /tmp/scratch/compat/browser2.mjs 'curbside webgl' > /tmp/scratch/compat/cur-webgl.log 2>&1; c=$?; echo "exit $c" >> /tmp/scratch/compat/cur-webgl.log; tail -60 /tmp/scratch/compat/cur-webgl.log; exit $c
