set -e
npm run typecheck
node scripts/api/build.mjs --check
npm run build
npm run test:package
