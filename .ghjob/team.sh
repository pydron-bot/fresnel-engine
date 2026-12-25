set -e
node scripts/build-studio-cli.mjs
time timeout 400 node scripts/studio-team-smoke.mjs
