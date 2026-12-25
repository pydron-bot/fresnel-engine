npm run build:site > /tmp/scratch/build.log 2>&1 || exit 1; for i in 1 2 3; do npm run test:visual -- --only=curbside-sterling --backend=webgl | grep changed; done
