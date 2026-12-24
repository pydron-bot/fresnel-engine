npm run build:demo > /tmp/scratch/build.log 2>&1 || exit 8
end=$((SECONDS+1100)); k=0; bad=0; while [ $SECONDS -lt $end ]; do k=$((k+1)); node tools/editor/world-models-smoke.mjs > /tmp/scratch/m.log 2>&1 || { bad=$((bad+1)); grep -E 'AssertionError|rror:' /tmp/scratch/m.log | head -3 | cut -c1-200; }; grep -E '^(MOVED|STILL)' /tmp/scratch/m.log | cut -c1-900; done; echo "failed $bad of $k"
