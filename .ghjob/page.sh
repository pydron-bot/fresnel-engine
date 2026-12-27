npm run build:demo > /tmp/scratch/build.log 2>&1 || exit 2
node scripts/smoke.mjs --only=feature-liquids
