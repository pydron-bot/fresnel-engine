set -u
npx vite build > /tmp/scratch/build.log 2>&1; echo "vite build exit $?"
ls -la dist-demo/features/grass
C=0
for b in webgpu webgl; do npm run test:smoke -- --backend=$b --only=feature-grass --seconds=6 --viewport=640x360 || C=1; done
npm run test:smoke -- --backend=webgl --only=hub --seconds=6 || C=1
exit $C
