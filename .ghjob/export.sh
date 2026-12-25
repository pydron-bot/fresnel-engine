set -eo pipefail
npm run test:studio-export 2>&1 | tail -15
npm run test:studio-missions 2>&1 | tail -15
