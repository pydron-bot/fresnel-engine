npx vite build > /tmp/new.txt 2>&1 || tail -20 /tmp/new.txt
node scripts/travel-probe.mjs --menu --shaky --route=city,sterling --tier=phone --backend=webgl; a=$?
node scripts/travel-probe.mjs --route=city,sterling,city --tier=phone --backend=webgpu; b=$?
exit $((a+b))
