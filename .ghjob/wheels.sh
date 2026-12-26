set -o pipefail; npm run build:site 2>&1 | tail -2 || exit 1
xvfb-run -a npm run test:curbside:wheels 2>&1 | tail -30
