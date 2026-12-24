npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgpu --approve
git show 4672a23~1:src/webgpu/foliage/foliageField.ts > src/webgpu/foliage/foliageField.ts
npm run build:site > /tmp/new.log 2>&1 || { tail -20 /tmp/new.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgpu; [ $? != 0 ]
