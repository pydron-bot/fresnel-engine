npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts" > /tmp/scratch/build.txt 2>&1 || { tail -30 /tmp/scratch/build.txt; exit 1; }
node scripts/curbside-counts.mjs --dir=dist-counts --budget; echo "counts exit $?"
npx vite preview --config vite.curbside.config.ts --outDir "$PWD/dist-counts" --port 4199 --strictPort > /tmp/scratch/preview.txt 2>&1 &
sleep 6
node /tmp/scratch/rev6-clouds/probe.mjs http://localhost:4199/index.html webgl; echo "webgl exit $?"
kill %1
