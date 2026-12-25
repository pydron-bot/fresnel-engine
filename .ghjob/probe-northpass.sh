export WT=$PWD DIST=/tmp/dist
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir 2>&1 | tail -1
node /tmp/scratch/rev-places/probe.mjs northpass webgl
