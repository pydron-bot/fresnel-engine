node /tmp/scratch/blank4/patch.mjs || exit 1
npx vite build > /tmp/build.log 2>&1 || { tail -5 /tmp/build.log; exit 1; }
for i in 1 2 3 4 5 6; do timeout 280 node scripts/smoke.mjs --only=render-lab --backend=webgl --shots=/tmp/sh$i 2>&1 | grep -E "^ok|^FAIL|OWN|console|pageerror" | cut -c1-420; done; exit 0
