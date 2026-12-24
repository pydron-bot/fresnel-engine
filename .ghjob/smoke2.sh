for f in examples/curbside-city/carFx.ts src/vfx/weather.ts src/webgpu/sky/clouds.ts; do git show 5e592c8:$f > $f; done
npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high,curbside-lowkey,curbside-testlake --backend=webgpu
