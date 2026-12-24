npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -1; echo "<html></html>" > dist-demo/index.html
node scripts/travel-probe.mjs --size=320x180 --route=city,lowkey,city --laps=3 --backend=webgpu --timeout=900; a=$?
exit $a
