node /tmp/scratch/ghjob-jobs/voyage/patch.mjs || exit 7
npm run build > /tmp/scratch/build.log 2>&1 || exit 8
timeout 1500 node scripts/external-game.mjs --backend=webgpu 2>&1 | grep -vE '^ *(npm|dist)' | tail -60; exit ${PIPESTATUS[0]}
