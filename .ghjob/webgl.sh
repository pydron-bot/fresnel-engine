npm run build:demo > /tmp/scratch/build.log 2>&1 || exit 8
CURBSIDE_DIST=dist-demo/curbside npm run test:curbside:phone -- --backend=webgl 2>&1
