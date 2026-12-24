npx vite build --config vite.curbside.config.ts --outDir /tmp/dist --emptyOutDir > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
r=0; for j in r1 r1-gl r1-high n1-maps; do echo "== $j"; timeout 900 node /tmp/scratch/look/shots.mjs /tmp/dist /tmp/scratch/look/jobs/$j.json /tmp/pictures-stay-here || r=1; done; exit $r
