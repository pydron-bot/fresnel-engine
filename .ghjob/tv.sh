npm run build:site > /tmp/b.out 2>&1 || tail -20 /tmp/b.out
npm run test:visual -- --backend=webgl --only=tether 2>&1 | tail -5
npm run test:visual -- --backend=webgpu --only=tether 2>&1 | tail -5
npm run test:visual:self 2>&1 | tail -8
npm run test:lighting 2>&1 | tail -12
