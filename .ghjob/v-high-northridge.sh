npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 9; }
node scripts/visual/run.mjs --only=curbside-northridge-high
