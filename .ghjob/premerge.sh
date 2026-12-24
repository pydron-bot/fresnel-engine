git checkout -q -f 993e9af || exit 2
npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high,curbside-lowkey,curbside-testlake --backend=webgpu
