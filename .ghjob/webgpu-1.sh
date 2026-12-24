
node /tmp/scratch/ghjob-jobs/choice/look.mjs || exit 7
npm run build > /tmp/scratch/build.log 2>&1 || exit 8
timeout 1500 node scripts/external-game.mjs --backend=webgpu 2>&1 | grep -E 'CHOICE|played|passed|rror' | tail -40; c=${PIPESTATUS[0]}; kill $(jobs -p) 2>/dev/null; exit $c
