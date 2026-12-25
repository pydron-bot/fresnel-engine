npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
time npm run test:curbside:travel -- --size=320x180 --own --save --turnback=0.4 --laps=2 --route=city,lowkey,city; a=$?
time npm run test:curbside:travel -- --size=320x180 --own --save --menu --route=city,lowkey,city; b=$?
echo "turnback $a menu $b"; exit $((a+b))
