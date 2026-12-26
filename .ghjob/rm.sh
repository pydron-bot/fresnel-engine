set -e
cp /tmp/scratch/studio5/review-pick/gh2/rp-page.ts /tmp/scratch/studio5/review-pick/gh2/rp-run.mjs scripts/
timeout 500 node scripts/rp-run.mjs
