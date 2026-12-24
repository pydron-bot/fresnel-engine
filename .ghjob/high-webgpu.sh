set -e -o pipefail; npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -2; echo "<html></html>" > dist-demo/index.html
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgpu --approve || true
for i in 1 2; do echo "== run $i"; node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgpu || true; done; true
