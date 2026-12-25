npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
cp /tmp/scratch/beach-fix/dbg.mjs scripts/dbg.mjs
for i in 1 2 3 4; do timeout 300 node scripts/dbg.mjs --dir=/tmp/head --page=/index.html --map=northridge --cross=lowkey --speed=25 --list=3 2>&1 | grep -E "CROSSING| s: | none: |the town" | cut -c1-300; done
