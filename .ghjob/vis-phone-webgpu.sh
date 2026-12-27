npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
node scripts/visual/run.mjs --only=curbside --skip=curbside-city-high,curbside-northridge-high --backend=webgpu
