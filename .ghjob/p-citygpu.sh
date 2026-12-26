npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/examples/curbside-city --emptyOutDir 2>&1 | tail -1
node scripts/curbside-player.mjs --map=city --backend=webgpu 2>&1 | tail -30; exit ${PIPESTATUS[0]}
