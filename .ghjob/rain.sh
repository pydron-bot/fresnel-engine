git diff --stat 714d497 HEAD -- src/vfx/weather.ts
git show 714d497:src/vfx/weather.ts > src/vfx/weather.ts
npm run build:demo > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgpu
