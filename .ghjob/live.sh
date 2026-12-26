cd /tmp/scratch/live84 || exit 1
(timeout 420 node look.mjs curbside; echo "exit $?") & (timeout 480 node look.mjs level; echo "exit $?") & wait
