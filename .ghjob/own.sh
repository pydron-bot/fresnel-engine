set -x
npm run -s build:studio 2>&1 | tail -4
cp /tmp/scratch/rev-towns/own.mjs ./own.mjs
timeout 1500 node own.mjs
