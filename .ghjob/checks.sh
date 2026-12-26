set -o pipefail; r=0
npm run typecheck 2>&1 | tail -5 || r=1
git fetch -q --depth=1 origin f2e384aa7cb5f7a8ed03f7925d472d6e06b8ae9b && git worktree add -q /tmp/base f2e384aa7cb5f7a8ed03f7925d472d6e06b8ae9b && ln -s $PWD/node_modules /tmp/base/node_modules
node scripts/sim-bench.mjs --against=/tmp/base 2>&1 | tail -60 || r=1
npm run test:curbside:touch 2>&1 | tail -25 || r=1
exit $r
