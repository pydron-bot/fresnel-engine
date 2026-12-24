npx vite build > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/travel-probe.mjs --size=320x180 --timeout=900 --tier=phone --backend=webgpu --turnback=0.2,0.45 --route=city,lowkey,city 2>&1 | grep -v '^ *|' | cut -c1-900; exit ${PIPESTATUS[0]}
