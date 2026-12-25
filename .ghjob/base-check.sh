cp /tmp/scratch/studio-components/studio-prefabs-smoke.mjs scripts/
mkdir -p test-results
export CHECK_RESULTS=test-results
time node scripts/studio-components-smoke.mjs; time node scripts/studio-prefabs-smoke.mjs
