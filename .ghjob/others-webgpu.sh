npm run build:demo 2>&1 | tail -1
node scripts/visual/run.mjs --only=render-lab,foliage,tether,bay,studio --backend=webgpu
