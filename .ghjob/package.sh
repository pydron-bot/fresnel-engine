set -eo pipefail
npm run build:curbside
npm run build
npm run test:package
