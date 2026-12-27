set -x
npx vite build --logLevel error
npm run test:visual -- --backend=webgl --only=curbside-city --out=/tmp/scratch/vis
