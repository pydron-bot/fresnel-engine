cd /home/runner/work/fresnel-engine/fresnel-engine; mkdir -p /tmp/scratch/travel
npx vite build -c vite.curbside.config.ts --outDir /tmp/scratch/travel/dist2 --emptyOutDir 2>&1 | tail -2
timeout 1100 node scripts/travel-probe.mjs --dir=/tmp/scratch/travel/dist2 --page=/index.html --size=320x180 --timeout=300 --stars=2 --json=/tmp/scratch/travel/links.json
