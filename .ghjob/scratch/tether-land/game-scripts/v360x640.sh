npm run build:tether 2>&1 | tail -1
cp /tmp/scratch/tether-land/game-scripts/ui4.mjs scripts/zzui4.mjs
timeout 1000 node scripts/zzui4.mjs 360x640 phone 2>&1
