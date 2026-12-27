run() { echo "## $1"; timeout 700 node tools/editor/roads-smoke.mjs > r.out 2>&1; echo "exit $?"; grep -vE '^\s+(draws|triangles|s|offset|hits)' r.out | head -14 | cut -c1-220; tail -3 r.out | cut -c1-200; }
rm -rf node_modules/.vite tools/editor/node_modules
run "this branch, cold cache"
run "this branch, cache left by the run before"
rm -rf node_modules/.vite tools/editor/node_modules
run "this branch, cold again"
git fetch -q --depth 1 origin wip/next-land && git worktree add -q ../base FETCH_HEAD && ln -s "$PWD/node_modules" ../base/node_modules && cd ../base && rm -rf node_modules/.vite && run "base, cold cache"
