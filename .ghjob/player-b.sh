npx vite build > /tmp/build.log 2>&1 || { tail -20 /tmp/build.log; exit 1; }
r=0; for i in 1 2 3 4 5; do timeout 400 node scripts/curbside-player.mjs > /tmp/p$i.txt 2>&1 || r=1; grep -hE "fastest|Assertion" /tmp/p$i.txt | cut -c1-420; done; exit $r
