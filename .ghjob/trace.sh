npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
cp /tmp/scratch/beach-fix/dbg2.mjs scripts/dbg2.mjs
nproc; grep -m1 "model name" /proc/cpuinfo
for i in 1 2 3 4 5; do timeout 300 node scripts/dbg2.mjs --dir=/tmp/head --page=/index.html --routes=beach --profile 2>&1 | grep -E "^== |^T |→|now:|rror" | cut -c1-330; done
