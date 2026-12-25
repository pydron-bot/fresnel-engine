npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
for i in 1 2 3; do npm run test:curbside:travel -- --size=320x180 --backend=webgl --route=city,lowkey --timeout=600 --lose --own --share=0.05 --save || f=1; done; exit ${f:-0}
