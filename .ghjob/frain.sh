set -x
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
R=0
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,inland --view=overhead --rain --profile --budget || R=1
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach --backend=webgl --profile --budget || R=1
exit $R
