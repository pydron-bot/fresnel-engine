set -x
npx vite build --logLevel error
npm run test:visual -- --backend=webgpu --only=curbside --out=/tmp/scratch/vis
