npm run build:tether 2>&1 | tail -1
cp /tmp/scratch/tether-land/game-scripts/ui5.mjs scripts/zzui5.mjs
timeout 1000 node scripts/zzui5.mjs 1280x760 desk 2>&1
