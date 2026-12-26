code=0
npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
for m in sterling lowkey palmera northpass northridge testlake city; do
  timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=$m --town --profile --budget --label=budget > /tmp/o.log 2>&1; c=$?; grep "TABLE\|FAILED" /tmp/o.log
  [ $c = 0 ] || { echo "$m exit $c"; tail -40 /tmp/o.log | cut -c1-500; code=1; }
done
timeout 900 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --routes=beach,back,inland --profile --budget > /tmp/o.log 2>&1; c=$?; grep "^==\|over 33:\|FAILED\|draws median" /tmp/o.log; [ $c = 0 ] || { echo "seafront exit $c"; tail -40 /tmp/o.log | cut -c1-500; code=1; }
exit $code
