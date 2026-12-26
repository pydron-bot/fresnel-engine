set -o pipefail; r=0; npm run build:site 2>&1 | tail -2 || exit 1
REGIONS=testlake,lowkey,northridge npm run test:curbside:regions 2>&1 | tail -25 || r=1
npm run test:curbside:palmera -- --events 2>&1 | tail -25 || r=1
npm run test:curbside:northpass 2>&1 | tail -20 || r=1
exit $r
