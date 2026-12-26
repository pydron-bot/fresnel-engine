npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 2900 node scripts/travel-probe.mjs --route=city,sterling,city --laps=4 --backend=webgpu > /tmp/t.out 2>&1; c=$?
grep "crossings:\|problem\|error\|on the road\|grew\|^  [a-z]* to\|Every" /tmp/t.out | cut -c1-700; exit $c
