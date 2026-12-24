grep -m1 "model name" /proc/cpuinfo
npm run build:demo 2>&1 | tail -1
node scripts/visual/run.mjs --only=curbside --skip=curbside-city-high,curbside-northridge-high --backend=webgpu
