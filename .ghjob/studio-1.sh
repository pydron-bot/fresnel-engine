mkdir -p /tmp/scratch/visual-review/2; npm run build:demo > /tmp/scratch/visual-review/2/build.log 2>&1 || exit 9; rc=0
for t in signals-smoke world-authoring-smoke touch-smoke world-portability-smoke; do node tools/editor/$t.mjs > /tmp/scratch/visual-review/2/$t.log 2>&1; c=$?; echo exit $c >> /tmp/scratch/visual-review/2/$t.log; echo "$t: $c"; [ $c = 0 ] || rc=1; done; exit $rc
