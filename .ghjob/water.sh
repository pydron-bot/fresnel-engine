set -o pipefail
npm run build:site 2>&1 | tail -1 || exit 1
echo MINE; xvfb-run -a npm run test:curbside:water -- --webgl 2>&1 | tail -30; echo "exit $?"
git fetch -q --depth=1 origin wip/rc77 && git worktree add -q /tmp/base FETCH_HEAD && ln -s $PWD/node_modules /tmp/base/node_modules && cd /tmp/base && npm run build:site 2>&1 | tail -1
echo BASE; xvfb-run -a npm run test:curbside:water -- --webgl 2>&1 | tail -30; echo "exit $?"
