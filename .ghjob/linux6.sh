cd /tmp/scratch/skylight/mac && timeout 200 node chrome.mjs "?victim=1&s=15" /tmp/scratch/skylight/mac/out/gh6 48811; cut -c1-300 out/gh6/log.txt | tail
