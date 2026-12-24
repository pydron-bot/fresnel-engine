npx vite build --minify false > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/travel-probe.mjs --size=320x180 --timeout=900 --tier=phone --backend=webgpu --own --route=city,lowkey,northridge --pieces=400 2>&1 | cut -c1-6000
