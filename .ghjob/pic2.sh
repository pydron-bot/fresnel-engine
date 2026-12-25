npm run build:demo > /tmp/scratch/build.log 2>&1 || exit 1; time npm run test:visual -- --backend=webgl --shard=2/3 --skip=curbside-city-high,curbside-northridge-high
