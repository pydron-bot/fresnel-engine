git worktree add -q /tmp/m origin/main 2>/dev/null || { git fetch -q origin main; git worktree add -q /tmp/m FETCH_HEAD; }; ln -s $PWD/node_modules /tmp/m/node_modules; cd /tmp/m; git log --oneline -1; npm run build:tether 2>&1 | tail -1
for i in 1 2 3; do s=$SECONDS; node scripts/tether-room-smoke.mjs 2>&1 | tail -12; echo "main run $i exit ${PIPESTATUS[0]} $((SECONDS-s)) s"; done
