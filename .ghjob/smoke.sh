set -e -o pipefail
npm run build:demo 2>&1 | tail -5
node scripts/smoke.mjs --only=feature-liquids --seconds=5
node scripts/smoke.mjs --only=features-catalog --seconds=5
