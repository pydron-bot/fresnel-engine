mkdir -p /tmp/scratch/compat/shots
timeout 1700 node /tmp/scratch/compat/browser2.mjs curbside > /tmp/scratch/compat/cur.log 2>&1; c=$?; echo "exit $c" >> /tmp/scratch/compat/cur.log; tail -60 /tmp/scratch/compat/cur.log; exit $c
