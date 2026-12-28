set -e
npm run -s build:site
node scripts/smoke.mjs --only=feature-ropes --backend=both
