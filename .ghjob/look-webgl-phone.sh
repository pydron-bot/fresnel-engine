set -x
npm run build:site > /dev/null || exit 9
npm run test:visual -- --backend=webgl --only=curbside --skip=curbside-city-high,curbside-northridge-high
