npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -1; echo "<html></html>" > dist-demo/index.html
r=0
node scripts/bench.mjs --page=curbside-city "--query=map=northridge&instanceTwins=check" --backend=webgpu --tiers=high --scenarios=idle --quick --ci --budget=0 --viewport=640x360 | grep -v "…" || r=1
node scripts/bench.mjs --page=curbside-city "--query=map=city&instanceTwins=check" --backend=webgpu --tiers=ultra --scenarios=idle --quick --ci --budget=0 --viewport=640x360 --timeout=1500 | grep -v "…" || r=1
exit $r
