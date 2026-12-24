cd /tmp/scratch/skylight/mac && PICS=1 timeout 700 node chrome.mjs "?spy=force&inplay=1" /tmp/scratch/skylight/mac/out/gh4 48811; cut -c1-600 out/gh4/log.txt | tail -60
