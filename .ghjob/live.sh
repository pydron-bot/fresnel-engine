cd /tmp/scratch/live106 || exit 1
(timeout 420 node look.mjs break; echo "exit $?") & (timeout 480 node look.mjs level; echo "exit $?") & wait
