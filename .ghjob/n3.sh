npx vite build > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
for m in city palmera "city&mission=lightsout" northpass; do node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --tiers=high --scenarios=night --viewport=640x360 --backend=webgpu --query=map=$m; done
