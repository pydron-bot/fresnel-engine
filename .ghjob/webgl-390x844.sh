node /tmp/scratch/ghjob-jobs/voyage2/patch.mjs 390x844 || exit 7
npm run build > /tmp/scratch/build.log 2>&1 || exit 8
timeout 1800 node scripts/external-game.mjs --backend=webgl 2>&1 | grep -E 'PEAK|passed|rror' | tail -40; exit ${PIPESTATUS[0]}
