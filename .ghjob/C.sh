mkdir -p /tmp/scratch/reliability-review
cd /home/runner/work/fresnel-engine/fresnel-engine; O=/tmp/scratch/reliability-review
npm run -s build:curbside > $O/bc.log 2>&1; echo "exit $?" >> $O/bc.log
timeout 700 node $O/x-curb.mjs --backend=webgl --shots=$O/c > $O/xc-webgl.log 2>&1; echo "exit $?" >> $O/xc-webgl.log
grep -h '^exit' /tmp/scratch/reliability-review/*.log
