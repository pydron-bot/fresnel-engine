set -e
npm run build:site > /tmp/scratch/build.log 2>&1 || { tail -40 /tmp/scratch/build.log; exit 1; }
ls -la dist-demo/assets/baked dist/assets/baked 2>/dev/null || true
node scripts/smoke.mjs --only=feature-baked-light --backend=both --viewport=640x360
