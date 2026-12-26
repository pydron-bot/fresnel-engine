cd /tmp/scratch/live104 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (timeout 420 node look.mjs door; echo "exit $?") & wait
