npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
time npm run test:curbside:travel -- --size=320x180 --own --share=0.05 --route=northridge,northpass,northridge,lowkey,palmera,sterling,palmera,lowkey; a=$?
time npm run test:curbside:travel -- --size=320x180 --backend=webgl --route=city,lowkey --timeout=600 --lose --own --share=0.05 --save; b=$?
echo "roads $a gl $b"; exit $((a+b))
