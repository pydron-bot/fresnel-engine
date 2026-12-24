cd /tmp/scratch/skylight/mac && timeout 700 node chrome.mjs "?spy=full" /tmp/scratch/skylight/mac/out/gh1; ls out/gh1; cut -c1-600 out/gh1/log.txt | head -170
