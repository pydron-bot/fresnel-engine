git show 5e592c8:examples/curbside-city/carFx.ts > examples/curbside-city/carFx.ts
npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high,curbside-lowkey,curbside-testlake --backend=webgpu
