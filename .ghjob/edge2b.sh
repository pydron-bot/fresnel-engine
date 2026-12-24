set -e
git checkout -qf 9f7e122c660322dc1898889a5e368638c53526b9
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir 2>&1 | tail -2
timeout 2400 node /tmp/scratch/look/shots.mjs /tmp/dist /tmp/scratch/look/jobs/edge2b.json
