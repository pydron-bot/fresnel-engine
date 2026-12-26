npx vite build > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
cp -r dist-demo /tmp/a
sed -i 's/ahead: 8, soon: 8, now: 24/ahead: 8, soon: 12, now: 24/' examples/curbside-city/travel/nextPlace.ts; git diff --stat -- examples
npx vite build > /tmp/b.txt 2>&1 || exit 1
for i in 1 2; do for d in /tmp/a dist-demo; do echo "== $d"; node scripts/curbside-beach.mjs --dir=$d --tier=phone --map=city --cross=sterling | grep "own ms\|frames over\|CROSSING\|another place"; done; done
