npm run build:site > /tmp/scratch/build.log 2>&1 || npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
node scripts/lighting-check.mjs
