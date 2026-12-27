set -x
r=0
npm run test:curbside:boards || r=1
npx vite build --logLevel error
npm run test:curbside:landmarks -- --webgl || r=1
node scripts/curbside-landmarks.mjs || r=1
exit $r
