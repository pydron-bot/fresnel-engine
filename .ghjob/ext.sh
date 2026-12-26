set -e
npm run build 2>&1 | tail -1
npm run test:external 2>&1 | tail -25
npm run build:demo 2>&1 | tail -1
npm run test:learning 2>&1 | tail -25
