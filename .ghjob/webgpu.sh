node /tmp/scratch/ghjob-jobs/voyage2/patch.mjs 844x390 || exit 7
sed -i 's/viewport: { width: 844, height: 390 } }/viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 }/' scripts/external-game.mjs; grep -c 'deviceScaleFactor: 2' scripts/external-game.mjs || exit 6
npm run build > /tmp/scratch/build.log 2>&1 || exit 8
timeout 2400 node scripts/external-game.mjs --backend=webgpu 2>&1 | grep -E 'PEAK|passed|rror' | tail -40; exit ${PIPESTATUS[0]}
