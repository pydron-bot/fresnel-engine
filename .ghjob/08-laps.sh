cd /home/runner/work/fresnel-engine/fresnel-engine; mkdir -p /tmp/scratch/travel
npx vite build -c vite.curbside.config.ts --outDir /tmp/scratch/travel/dist2 --emptyOutDir 2>&1 | tail -2
timeout 1500 node scripts/travel-probe.mjs --dir=/tmp/scratch/travel/dist2 --page=/index.html --size=256x144 --timeout=300 --from=300 --laps=5 --route=city,lowkey,city --json=/tmp/scratch/travel/laps.json
