cd /tmp/scratch/live103 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (timeout 420 node look.mjs pick; echo "exit $?") & wait
