set -e
npm run build:site > /tmp/scratch/build.txt 2>&1
node scripts/curbside-studio.mjs; node scripts/studio-home-smoke.mjs; node scripts/studio-project-smoke.mjs; node scripts/director.mjs
