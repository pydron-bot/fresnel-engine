npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
code=0
for n in 1 2 3 4 5 6; do
  timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=palmera --town --profile --budget --label=run$n > /tmp/p.log 2>&1; c=$?
  echo "palmera run $n: exit $c"; grep "TABLE\|FAILED\|pageerror" /tmp/p.log | cut -c1-6000
  if ! grep -q TABLE /tmp/p.log; then code=1; echo "NO TABLE LINE, the whole output:"; cut -c1-6000 /tmp/p.log; fi
  [ $c = 0 ] || code=1
done
exit $code
