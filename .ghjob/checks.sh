set -o pipefail; r=0
npm run typecheck 2>&1 | tail -5 || r=1
git fetch -q --depth=1 origin 5ecc03f2aca12747dd4f58757ce63758cd3129b5 && git worktree add -q /tmp/base 5ecc03f2aca12747dd4f58757ce63758cd3129b5 && ln -s $PWD/node_modules /tmp/base/node_modules
node scripts/sim-bench.mjs --against=/tmp/base 2>&1 | tail -60 || r=1
npm run test:curbside:touch 2>&1 | tail -25 || r=1
exit $r
