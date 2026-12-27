sed -i 's/const STRAIN_CUTOFF = 3;/const STRAIN_CUTOFF = 1;/;s/const STRAIN_DISSIPATION = 0.6;/const STRAIN_DISSIPATION = 1.2;/' src/experimental/fireVolume/library/FireSimulation.ts
grep -n 'const STRAIN' src/experimental/fireVolume/library/FireSimulation.ts
node scripts/fire-volume-counts.mjs --only=city-near-blast --trace --map
