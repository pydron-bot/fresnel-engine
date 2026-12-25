c=0; for t in test:studio test:studio-recovery test:studio-worlds; do npm run $t > /tmp/scratch/o.txt 2>&1; r=$?; tail -3 /tmp/scratch/o.txt; echo "$t $r"; [ $r = 0 ] || c=1; done; exit $c
