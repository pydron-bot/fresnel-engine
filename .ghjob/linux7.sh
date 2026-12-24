cd /tmp/scratch/skylight/mac && timeout 200 node chrome.mjs "?spy=force&inplay=1&tier=phone" /tmp/scratch/skylight/mac/out/gh7 48811; cut -c1-500 out/gh7/log.txt | tail -60
