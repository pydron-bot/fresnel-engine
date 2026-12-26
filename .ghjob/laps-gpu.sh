npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 3300 node scripts/travel-probe.mjs --route=city,sterling,city --laps=4 --backend=webgpu --timeout=600 > /tmp/t.out 2>&1; c=$?
grep "crossings\|problem\|rror\|grew\|Every\|left:\|on the road\|^  [a-z]* to" /tmp/t.out | cut -c1-500; exit $c
