sed -i 's/const PLUME_THINNING = 1.4/const PLUME_THINNING = 1.4/; s/(load - 0.25)/(load - 0.05)/' src/experimental/fireVolume/fireVolume.ts
grep -n 'PLUME_THINNING =\|(load - ' src/experimental/fireVolume/fireVolume.ts
timeout 3000 node scripts/fire-volume-counts.mjs --only=city-near-burn --seconds=7 --trace --map
