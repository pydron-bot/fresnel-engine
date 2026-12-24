git worktree add -q /tmp/m origin/main 2>/dev/null || { git fetch -q origin main; git worktree add -q /tmp/m FETCH_HEAD; }; ln -s $PWD/node_modules /tmp/m/node_modules; cd /tmp/m; npm run build:tether 2>&1 | tail -1
for m in nightfall terminal nightfall terminal; do echo "== main $m"; node /tmp/scratch/tether-land/online-probe/browser.mjs stall dist-tether $m; done
