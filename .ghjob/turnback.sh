set -e
npm run build:demo > /tmp/build.txt 2>&1 || { tail -30 /tmp/build.txt; exit 1; }
npm run test:curbside:travel -- --size=320x180 --own --save --turnback=0.4 --laps=2 --route=city,lowkey,city
npm run test:curbside:travel -- --size=320x180 --own --save --menu --route=city,lowkey,city
