npx vite build > /dev/null 2>&1; r=0; for i in 1 2; do node scripts/travel-probe.mjs --size=320x180 --backend=webgl --route=northridge,northpass,northridge --timeout=900 || r=1; done; exit $r
