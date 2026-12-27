npx vite build > /tmp/b.out 2>&1 || { tail -30 /tmp/b.out; exit 1; }
timeout 3200 node scripts/travel-probe.mjs --route=city,lowkey,northridge,lowkey,city --laps=2 --pieces=2 --timeout=700
