cd /home/runner/work/fresnel-engine/fresnel-engine; mkdir -p /tmp/scratch/travel; npx vite build -c vite.curbside.config.ts --outDir /tmp/scratch/travel/dist4 --emptyOutDir --minify false 2>&1 | tail -1
timeout 700 node scripts/travel-probe.mjs --dir=/tmp/scratch/travel/dist4 --page=/index.html --size=320x180 --timeout=600 --backend=webgl --route=city,lowkey --json=/tmp/scratch/travel/gl.json
