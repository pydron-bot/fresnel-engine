node /tmp/scratch/blank3/patch.mjs || exit 1
npx vite build > /tmp/build.log 2>&1 || { tail -5 /tmp/build.log; exit 1; }
for i in 1 2 3 4 5 6 7; do timeout 280 node scripts/smoke.mjs --only=render-lab --backend=webgl --shots=/tmp/sh$i 2>&1 | grep -E "^ok|^FAIL|blank|lost|AGAIN" | cut -c1-100; done; exit 0
