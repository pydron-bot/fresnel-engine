sed -i 's/const FADE = .75;/const FADE = .75;/' src/experimental/fireVolume/engine/shaders/lighting.ts
sed -i 's/const STRAIN_DISSIPATION = 0.3;/const STRAIN_DISSIPATION = 0.15;/' src/experimental/fireVolume/library/FireSimulation.ts
node scripts/fire-volume-counts.mjs --only=city-near-blast,city-near-burn --trace --map
