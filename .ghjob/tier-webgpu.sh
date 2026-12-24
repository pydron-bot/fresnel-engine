npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -1; echo "<html></html>" > dist-demo/index.html
cp /tmp/scratch/loading/jobs/tier/tier.mjs ./tier.mjs; node tier.mjs webgpu
