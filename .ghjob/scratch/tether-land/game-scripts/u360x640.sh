npm run build:tether 2>&1 | tail -1
cp /tmp/scratch/tether-land/game-scripts/ui3.mjs scripts/zzui3.mjs
timeout 900 node scripts/zzui3.mjs 360x640 phone 2>&1 | cut -c1-1200
