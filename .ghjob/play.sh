set -o pipefail; r=0; npm run build:site 2>&1 | tail -2 || exit 1
xvfb-run -a npm run test:curbside:response 2>&1 | tail -30 || r=1
xvfb-run -a npm run test:curbside:water -- --webgl 2>&1 | tail -20 || r=1
npm run test:curbside:campaign 2>&1 | tail -20 || r=1
npm run test:curbside:travel -- --size=320x180 --own --save --turnback=0.4 --laps=2 --route=city,lowkey,city 2>&1 | tail -20 || r=1
exit $r
