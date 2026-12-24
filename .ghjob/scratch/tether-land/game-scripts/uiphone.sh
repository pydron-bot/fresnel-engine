npm run build:tether 2>&1 | tail -3
cp /tmp/scratch/tether-land/game-scripts/ui.mjs scripts/zzui.mjs
timeout 3000 node scripts/zzui.mjs phone 2>&1 | cut -c1-2500
