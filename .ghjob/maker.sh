set -x
npm run build:site > /dev/null || exit 9
node scripts/curbside-maker.mjs
