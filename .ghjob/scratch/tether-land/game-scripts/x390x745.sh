npm run build:tether 2>&1 | tail -1
cp /tmp/scratch/tether-land/game-scripts/ui6.mjs scripts/zzui6.mjs
timeout 1000 node scripts/zzui6.mjs 390x745 phone 2>&1
