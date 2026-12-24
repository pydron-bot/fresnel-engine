cd /home/runner/work/fresnel-engine/fresnel-engine; T=/tmp/scratch/load-design/tools; D=/tmp/scratch/load-design/dist; O=/tmp/scratch/load-design/out; mkdir -p $O
grep -m1 "model name" /proc/cpuinfo
npx vite build -c vite.curbside.config.ts --outDir $D/curbside-city --emptyOutDir --minify false 2>&1 | tail -2; echo '<html></html>' > $D/index.html
R=0; n=0; L=()
boot() { n=$((n+1)); f=$O/$n.data; L+=($f); timeout 900 node $T/probe.mjs $D/curbside-city "$1" "$2" "$3" "$4" $f "$5" || R=1; node $T/row.mjs $f; }
node scripts/bench.mjs --page=curbside-city --dist=$D --backend=webgpu --tiers=high --scenarios=idle,combat --quick --ci --budget=0 --viewport=640x360 --query="map=northridge&lt=vtwins,cullprev,unlit" --timeout=1500 || R=1
node scripts/bench.mjs --page=curbside-city --dist=$D --backend=webgpu --tiers=high --scenarios=idle,combat --quick --ci --budget=0 --viewport=640x360 --query="map=sterling&lt=vtwins,cullprev,unlit" --timeout=1500 || R=1
exit $R
