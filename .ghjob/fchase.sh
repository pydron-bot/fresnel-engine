set -x
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
R=0
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,back,inland --profile --budget || R=1
for i in 1 2 3; do node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach --profile --budget || R=1; done
exit $R
