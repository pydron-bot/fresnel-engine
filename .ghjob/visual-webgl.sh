set -x
npx vite build --logLevel error
npm run test:visual -- --backend=webgl --only=curbside --out=/tmp/scratch/vis
