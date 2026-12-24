set -e

npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir 2>&1 | tail -2
timeout 2400 node /tmp/scratch/look/shots.mjs /tmp/dist /tmp/scratch/look/jobs/before-city-gl.json
