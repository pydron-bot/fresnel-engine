git fetch -q --depth 1 origin 8a05f935b835652e77a1be0d43f42a856cd06b34 && git checkout -q -f 8a05f935b835652e77a1be0d43f42a856cd06b34 || exit 1
npx vite build > /tmp/build.log 2>&1 || { tail -5 /tmp/build.log; exit 1; }
git diff --stat | cat; git log -1 --format=%h | cat
for i in 1 2 3 4 5 6; do timeout 280 node scripts/smoke.mjs --only=render-lab --backend=webgl --shots=/tmp/sh$i 2>&1 | grep -E "scene:|^ok|^FAIL|blank|lost" | cut -c1-90; done; exit 0
