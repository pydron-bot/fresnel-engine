npm run -s build:curbside > /tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
bad=0
for o in "" --home; do node scripts/reliability-curbside.mjs --only=report $o 2>&1 | cut -c1-260 | tail -45; [ ${PIPESTATUS[0]} = 0 ] || bad=1; done
exit $bad
