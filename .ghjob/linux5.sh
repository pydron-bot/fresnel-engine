cd /tmp/scratch/skylight/mac && timeout 300 node chrome.mjs "?stress=1&s=40" /tmp/scratch/skylight/mac/out/gh5 48811; cut -c1-300 out/gh5/log.txt | tail
