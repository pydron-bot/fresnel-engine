cd /tmp/scratch/skylight/mac && timeout 600 node chrome.mjs "?spy=reload&rounds=2" /tmp/scratch/skylight/mac/out/gh2; ls out/gh2; cut -c1-600 out/gh2/log.txt | head -100
