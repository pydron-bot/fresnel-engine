cd /tmp/scratch/skylight/mac && PICS=1 timeout 700 node chrome.mjs "?spy=force" /tmp/scratch/skylight/mac/out/gh3 48811; cut -c1-600 out/gh3/log.txt | tail -60
