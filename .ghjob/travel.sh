npx vite build --config vite.curbside.config.ts --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
bad=0
echo "## turned back"; timeout 900 node scripts/travel-probe.mjs --dir=/tmp/head --page=/index.html --route=city,sterling,city --turnback=0.38,0.75 2>&1 | cut -c1-300 | tail -60; [ ${PIPESTATUS[0]} = 0 ] || bad=1
echo "## menu"; timeout 600 node scripts/travel-probe.mjs --dir=/tmp/head --page=/index.html --route=city,sterling --menu 2>&1 | cut -c1-300 | tail -30; [ ${PIPESTATUS[0]} = 0 ] || bad=1
echo "## old"; timeout 600 node scripts/travel-probe.mjs --dir=/tmp/head --page=/index.html --route=city,sterling --old 2>&1 | cut -c1-300 | tail -30; [ ${PIPESTATUS[0]} = 0 ] || bad=1
exit $bad
