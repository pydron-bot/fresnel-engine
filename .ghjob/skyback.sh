for f in src/vfx/weather.ts src/webgpu/sky/clouds.ts; do git show 993e9af:$f > $f; done; git status --short | head
npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high,curbside-lowkey,curbside-testlake --backend=webgpu
