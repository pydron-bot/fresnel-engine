set -x
export NODE_OPTIONS=--max-old-space-size=6144
npx vite build 2>&1 | tail -4
cp /tmp/scratch/rev-towns/own.mjs ./own.mjs
timeout 1200 node own.mjs --site
