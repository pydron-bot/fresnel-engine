npm run build:demo > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
r=0; for m in city lowkey; do CITY_MAP=$m timeout 900 xvfb-run -a node scripts/curbside-water.mjs --webgl || r=1; done; exit $r
