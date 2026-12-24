git fetch -q --depth=1 origin main && git worktree add -q /tmp/old FETCH_HEAD && ln -s $PWD/node_modules /tmp/old/node_modules
(cd /tmp/old && node scripts/curbside-screens.mjs --query text=larger); echo "old $?"
