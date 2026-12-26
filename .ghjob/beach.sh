npx vite build > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
r=0
node scripts/curbside-beach.mjs --tier=phone --routes=beach,back,inland --budget | cut -c1-300 | grep -v "^      "; [ ${PIPESTATUS[0]} = 0 ] || r=1
node scripts/curbside-beach.mjs --tier=phone --map=city --cross=sterling --budget | grep -v "^      " | cut -c1-260; [ ${PIPESTATUS[0]} = 0 ] || r=1
node scripts/curbside-beach.mjs --tier=phone --map=northridge --cross=lowkey --budget | grep -v "^      "| cut -c1-260; [ ${PIPESTATUS[0]} = 0 ] || r=1
exit $r
