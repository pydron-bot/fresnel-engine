set -e
npm run build:demo 2>&1 | tail -1
npm run test:curbside:sound
npm run test:curbside:sound -- --webgl
npm run test:sound-space
node scripts/smoke.mjs --only=feature-sound-space
node scripts/smoke.mjs --only=curbside-city --backend=webgpu
npm run test:external
npm run test:learning
