set -e -o pipefail; npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -2; echo "<html></html>" > dist-demo/index.html
node scripts/bench.mjs --page=curbside-city --query=map=northridge --backend=webgpu --tiers=high --scenarios=idle,combat,chase --quick --ci --budget=0 --viewport=640x360
