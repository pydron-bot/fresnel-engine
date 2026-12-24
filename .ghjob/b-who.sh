cd /home/runner/work/fresnel-engine/fresnel-engine
git apply /tmp/scratch/heapwho/b.patch || exit 7
mkdir -p /tmp/scratch/travel; npx vite build -c vite.curbside.config.ts --outDir /tmp/scratch/travel/dist4 --emptyOutDir --minify false 2>&1 | tail -1
timeout 900 node scripts/travel-probe.mjs --dir=/tmp/scratch/travel/dist4 --page=/index.html --size=256x144 --timeout=300 --laps=2 --heap=/tmp/scratch/travel/heap --route=city,lowkey,city --json=/tmp/scratch/travel/laps.json | grep -E '^\[|problem|grew|length'
cd /tmp/scratch/travel/heap && node --max-old-space-size=9000 /tmp/scratch/heapwho/who.mjs after-2.heapsnapshot after-4.heapsnapshot
