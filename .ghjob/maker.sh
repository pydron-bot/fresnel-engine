set -e
npm run build:site > /tmp/scratch/build.txt 2>&1
node scripts/curbside-maker.mjs
