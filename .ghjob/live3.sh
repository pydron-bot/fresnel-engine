cd /tmp/scratch/live105 || exit 1
timeout 560 node look.mjs quality; echo "exit $?"
