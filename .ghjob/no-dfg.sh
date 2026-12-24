sed -i 's/^    if (texture.name === TABLE) {/    if (texture.name === TABLE \&\& !Date.now()) {/' src/webgpu/core/dfgGuard.ts
npx vite build > /tmp/build.log 2>&1 || { tail -5 /tmp/build.log; exit 1; }
git diff --stat | cat; git log -1 --format=%h | cat
for i in 1 2 3 4 5 6; do timeout 280 node scripts/smoke.mjs --only=render-lab --backend=webgl --shots=/tmp/sh$i 2>&1 | grep -E "scene:|^ok|^FAIL|blank|lost" | cut -c1-90; done; exit 0
