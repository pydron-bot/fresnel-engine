set -e
node scripts/build-studio-cli.mjs; ls -l dist/cli.mjs
time timeout 600 node scripts/studio-team-smoke.mjs
