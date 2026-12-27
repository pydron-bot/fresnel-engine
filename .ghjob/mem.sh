npm run -s build:studio 2>&1 | tail -1
cp /tmp/scratch/rev-towns/mem.mjs ./mem.mjs
timeout 1500 node mem.mjs
