set -o pipefail; r=0; npm run build:site 2>&1 | tail -2 || exit 1
npm run test:curbside:phone 2>&1 | tail -25 || r=1
npm run test:curbside:wheels 2>&1 | tail -15 || r=1
exit $r
