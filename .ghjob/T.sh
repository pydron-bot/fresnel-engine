mkdir -p /tmp/scratch/reliability-review
cd /home/runner/work/fresnel-engine/fresnel-engine; O=/tmp/scratch/reliability-review
npm run -s build:tether > $O/bt.log 2>&1; echo "exit $?" >> $O/bt.log
timeout 300 node $O/x-tether.mjs --backend=webgl --shots=$O/t > $O/xt-webgl.log 2>&1; echo "exit $?" >> $O/xt-webgl.log
timeout 400 node scripts/reliability-tether.mjs --backend=webgpu --shots=$O/t > $O/t-webgpu.log 2>&1; echo "exit $?" >> $O/t-webgpu.log
grep -h '^exit' /tmp/scratch/reliability-review/*.log
