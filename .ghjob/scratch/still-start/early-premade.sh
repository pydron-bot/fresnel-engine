set -o pipefail
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/scratch/dist > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 1500 node /tmp/scratch/still-start/start.mjs --dir=/tmp/scratch/dist --mode=tap --premade --wait=1.5 --noprofile --dpr=0.25 --list=60 --frames=30
