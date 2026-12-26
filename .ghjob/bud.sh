code=0
npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
end() { echo "$1: exit $2"; grep "TABLE\|FAILED\|pageerror" /tmp/o.log | cut -c1-6000; [ $2 = 0 ] || code=1; grep -q "$3" /tmp/o.log || { code=1; echo "$1 ENDED EARLY, the whole output:"; cut -c1-6000 /tmp/o.log; }; }
for m in sterling lowkey northpass northridge testlake city; do
  timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=$m --town --profile --budget --label=budget > /tmp/o.log 2>&1; end $m $? TABLE
done
timeout 900 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --routes=beach,back,inland --profile --budget > /tmp/o.log 2>&1; end seafront $? "== inland"; grep "^==\|over 33:\|draws median" /tmp/o.log
timeout 400 node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=sterling "--after=-300,-95;300,-95;0,-95" --cross=city --budget > /tmp/o.log 2>&1; end "sterling to city after the main street" $? CROSSING; grep "CROSSING\|cut:" /tmp/o.log
exit $code
