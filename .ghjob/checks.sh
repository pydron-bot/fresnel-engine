set -o pipefail; r=0
npm run typecheck 2>&1 | tail -5 || r=1
npm run bench:animation 2>&1 | tail -12
git fetch -q --depth=1 origin 1d4b2c61bb8930ce19a0e0828ffb16191345389e && git worktree add -q /tmp/base 1d4b2c61bb8930ce19a0e0828ffb16191345389e && ln -s $PWD/node_modules /tmp/base/node_modules
node scripts/sim-bench.mjs --against=/tmp/base 2>&1 | tail -60 || r=1
npm run test:curbside:touch 2>&1 | tail -25 || r=1
exit $r
