set -o pipefail; npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/examples/curbside-city --emptyOutDir 2>&1 | tail -1; r=0
node scripts/curbside-player.mjs --map=northpass 2>&1 | grep 'fastest\|near people\|arrest\|Error' | cut -c1-1500; [ ${PIPESTATUS[0]} = 0 ] || r=1
node scripts/curbside-player.mjs --map=city --backend=webgpu 2>&1 | grep 'fastest\|near people\|arrest\|Error' | cut -c1-1500; [ ${PIPESTATUS[0]} = 0 ] || r=1
node scripts/curbside-player.mjs --map=city --tier=high 2>&1 | grep 'fastest\|near people\|arrest\|Error' | cut -c1-1500; [ ${PIPESTATUS[0]} = 0 ] || r=1
exit $r
