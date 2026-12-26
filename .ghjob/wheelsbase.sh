set -o pipefail
git fetch -q --depth=1 origin 1d4b2c61bb8930ce19a0e0828ffb16191345389e && git worktree add -q /tmp/base FETCH_HEAD && ln -s $PWD/node_modules /tmp/base/node_modules && cd /tmp/base && git log -1 --oneline && npm run build:site 2>&1 | tail -1 || exit 1
xvfb-run -a npm run test:curbside:wheels 2>&1 | tail -30
