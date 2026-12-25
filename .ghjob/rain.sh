set -x
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
R=0
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,inland --view=overhead --rain --budget || R=1
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=walk,walkin --profile --budget || R=1
exit $R
