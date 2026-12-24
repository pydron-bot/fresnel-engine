set -e

npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
timeout 2400 node /tmp/scratch/aurora-review/shots.mjs /tmp/dist /tmp/scratch/aurora-review/jobs/higl.json
