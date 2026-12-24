git checkout -q -f 6e80dde || exit 2
npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-lowkey,curbside-northridge-high --backend=webgpu
