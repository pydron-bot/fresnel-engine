npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
npm run test:curbside:travel -- --size=320x180 --own --share=0.05 --route=northridge,northpass,northridge; a=$?
node scripts/curbside-northpass.mjs --budget --webgpu | tail -30; b=${PIPESTATUS[0]}
npm run test:curbside:touch; c=$?
echo "north $a budget $b touch $c"; exit $((a+b+c))
