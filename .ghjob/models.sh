npm run -s build:studio 2>&1 | tail -2
c=0
export MODELS_LAPS=25; echo "## quiet, 25 laps"; timeout 1500 node tools/editor/world-models-smoke.mjs > q.out 2>&1; r=$?; echo "exit $r"; [ $r = 0 ] || c=1; tail -c 3500 q.out
unset MODELS_LAPS
for i in 1 2 3 4; do (while [ ! -f stop ]; do :; done) & done
for i in 1 2 3; do echo "## loaded $i"; timeout 1200 node tools/editor/world-models-smoke.mjs > l.out 2>&1; r=$?; echo "exit $r"; [ $r = 0 ] || { c=1; grep -m5 -iE "error|expected|actual|!==" l.out; }; tail -c 1500 l.out; done; touch stop
exit $c
