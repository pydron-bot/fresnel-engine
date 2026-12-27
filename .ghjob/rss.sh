npm run -s build:studio 2>&1 | tail -1
cp /tmp/scratch/rev-towns/rss.mjs ./rss.mjs
timeout 1500 node rss.mjs
