cp /tmp/scratch/studio-components/studio-prefabs-smoke.mjs scripts/
mkdir -p test-results; export CHECK_RESULTS=test-results
VIEW=phone node scripts/studio-prefabs-smoke.mjs
