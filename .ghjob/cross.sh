npx vite build > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
r=0
node scripts/curbside-beach.mjs --tier=phone --map=city --cross=sterling | grep -v "^      " | cut -c1-260 || r=1
node scripts/curbside-beach.mjs --tier=phone --map=northridge --cross=lowkey | grep -v "^      "| cut -c1-260 || r=1
sed -i 's/ahead: 8, soon: 8, now: 24/ahead: 8, soon: 12, now: 24/' examples/curbside-city/travel/nextPlace.ts; git diff --stat
npx vite build > /tmp/b.txt 2>&1
echo "=== with 12 ms"
node scripts/curbside-beach.mjs --tier=phone --map=city --cross=sterling | grep -v "^      " | cut -c1-260 || r=1
node scripts/curbside-beach.mjs --tier=phone --map=northridge --cross=lowkey | grep -v "^      "| cut -c1-260 || r=1
exit $r
