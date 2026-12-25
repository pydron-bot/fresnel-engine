npx vite build > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
node scripts/travel-probe.mjs --route=city,lowkey,city --tier=phone --backend=webgl
node scripts/travel-probe.mjs --route=city,lowkey,city --tier=medium --backend=webgpu
