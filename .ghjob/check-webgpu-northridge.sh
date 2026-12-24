build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
build $PWD $PWD/dist-demo
node scripts/bench.mjs --page=curbside-city "--query=map=northridge&instanceTwins=check" --backend=webgpu --tiers=high --scenarios=idle --quick --ci --budget=0 --viewport=640x360 | cut -c1-900
exit ${PIPESTATUS[0]}
