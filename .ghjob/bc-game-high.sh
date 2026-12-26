set -o pipefail
npx vite build --config vite.curbside.config.ts --outDir /tmp/cd >/tmp/n.txt 2>&1 || tail -30 /tmp/n.txt
timeout 2700 node /tmp/scratch/break-cost/kit/game.mjs webgl high city 1
