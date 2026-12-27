npm run -s build:studio 2>&1 | tail -2
c=0
for s in "town-play-smoke --webgpu" roads-smoke world-smoke world-portability-smoke; do echo "## $s"; timeout 900 node tools/editor/${s% *}.mjs $(echo $s | cut -s -d" " -f2-) 2>&1 | tail -25; r=${PIPESTATUS[0]}; echo "## $s exit $r"; [ $r = 0 ] || c=1; done; exit $c
