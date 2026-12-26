set -e
cp /tmp/scratch/studio5/review-pick/gh/rp-page.ts /tmp/scratch/studio5/review-pick/gh/rp-run.mjs scripts/
timeout 500 node scripts/rp-run.mjs
npx vitest run tests/studioPicking.test.ts tests/surfaceSnap.test.ts tests/surfaceReview.test.ts tests/studioGuards.test.ts 2>&1 | tail -15
