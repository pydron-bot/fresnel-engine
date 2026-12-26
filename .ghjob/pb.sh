npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
node scripts/travel-probe.mjs --dir=/tmp/head --page=/index.html --own --pieces=45 --route=lowkey,northridge,northpass 2>&1 | cut -c1-240
exit 0
