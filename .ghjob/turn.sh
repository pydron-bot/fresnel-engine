set -x
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
R=0
node scripts/travel-probe.mjs --dir=/tmp/dist --page=/index.html --route=city,lowkey,city --turnback=0.4 --own || R=1
exit $R
