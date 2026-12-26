code=0
npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
for m in sterling lowkey palmera northpass northridge testlake city; do
  timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=$m --town --profile --budget --label=budget 2>&1 | grep "TABLE\|FAILED\|Error"; [ ${PIPESTATUS[0]} = 0 ] || { echo "$m FAILED"; code=1; }
done
timeout 900 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --routes=beach,back,inland --profile --budget 2>&1 | grep "^==\|over 33:\|FAILED\|draws median"; [ ${PIPESTATUS[0]} = 0 ] || { echo "seafront FAILED"; code=1; }
exit $code
