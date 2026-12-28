set -x
npm run build:site > /dev/null || exit 9
npm run test:visual -- --only=curbside-city --backend=webgpu; a=$?
npm run test:visual -- --only=curbside-city --skip=curbside-city-high --backend=webgl; b=$?
exit $((a+b))
