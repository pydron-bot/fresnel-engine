set -x
npx vite build --logLevel error
npm run test:visual -- --backend=webgpu --only=curbside-city --out=/tmp/scratch/vis
