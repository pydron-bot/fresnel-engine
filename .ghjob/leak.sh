mkdir -p /tmp/scratch/reliability-review/c /tmp/scratch/reliability-review/t; rc=0; run() { local log=$1 t=$2; shift 2; timeout $t "$@" > /tmp/scratch/reliability-review/$log.log 2>&1; local c=$?; echo "exit $c" >> /tmp/scratch/reliability-review/$log.log; echo "$log: $c"; [ $c = 0 ] || rc=1; }
run bt 300 npm run -s build:tether
run leak-webgl 600 node /tmp/scratch/reliability-review/leak.mjs --backend=webgl
exit $rc
