set -o pipefail
npx vite build --config vite.curbside.config.ts --outDir /tmp/cd >/tmp/n.txt 2>&1 || tail -30 /tmp/n.txt
code=0; for a in "webgl phone city 1" "webgl phone city 4" "webgpu phone city 1"; do timeout 1000 node /tmp/scratch/break-cost/kit/game.mjs $a || code=1; done; exit $code
