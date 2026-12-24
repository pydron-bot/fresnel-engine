grep -m1 "model name" /proc/cpuinfo
npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -1; echo "<html></html>" > dist-demo/index.html
node scripts/visual/run.mjs --only=curbside --backend=webgpu
