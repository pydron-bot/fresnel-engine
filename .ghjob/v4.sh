npm run build:demo > /tmp/scratch/build.log 2>&1 || exit 8
for t in world-smoke world-portability-smoke signals-smoke world-models-smoke; do node tools/editor/$t.mjs > /tmp/scratch/$t.log 2>&1; echo "$t: $?"; done
bad=0; for i in $(seq 24); do node tools/editor/world-authoring-smoke.mjs > /tmp/scratch/a.log 2>&1 || { bad=$((bad+1)); grep -E 'rror|!==|changed size|smoke.mjs:' /tmp/scratch/a.log | cut -c1-300 | head -6; }; done; echo "failed $bad of 24"; [ $bad = 0 ]
