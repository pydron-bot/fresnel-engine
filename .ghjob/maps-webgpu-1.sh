npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -1; echo "<html></html>" > dist-demo/index.html
r=0; for m in city lowkey; do node scripts/bench.mjs --page=curbside-city --query=map=$m --backend=webgpu --tiers=phone,high,ultra --scenarios=idle --quick --ci --budget=0 --viewport=640x360 --timeout=1200 | grep -v "…" || r=1; done; exit $r
