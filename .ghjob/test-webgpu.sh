set -e
npm run build > /tmp/build.log 2>&1
npm run test:first-game -- --backend=webgpu
