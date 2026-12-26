set -o pipefail; npm run build:curbside 2>&1 | tail -2 || exit 1
npm run test:curbside:phone 2>&1 | tail -30
