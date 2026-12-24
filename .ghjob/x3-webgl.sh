mkdir -p /tmp/scratch/reliability-review/c /tmp/scratch/reliability-review/t; rc=0; run() { local log=$1 t=$2; shift 2; timeout $t "$@" > /tmp/scratch/reliability-review/$log.log 2>&1; local c=$?; echo "exit $c" >> /tmp/scratch/reliability-review/$log.log; echo "$log: $c"; [ $c = 0 ] || rc=1; }
run bc 400 npm run -s build:curbside
run x3-webgl 1200 node /tmp/scratch/reliability-review/x3-curb.mjs --backend=webgl --shots=/tmp/scratch/reliability-review/c
exit $rc
