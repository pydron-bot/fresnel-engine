# The new build and the live one on the same machine, one after the other: towns picked on the world map.
git fetch -q --depth=1 origin main && git worktree add -q /tmp/live FETCH_HEAD && ln -s "$PWD/node_modules" /tmp/live/node_modules
(npx vite build > /tmp/new.txt 2>&1 || tail -20 /tmp/new.txt) & (cd /tmp/live && npx vite build > /tmp/old.txt 2>&1 || tail -20 /tmp/old.txt) & wait
R="--menu --route=city,palmera,sterling,lowkey --tier=phone --backend=webgpu"
echo "=== live"; node scripts/travel-probe.mjs $R --dir=/tmp/live/dist-demo
echo "=== new"; node scripts/travel-probe.mjs $R --first=1 --bar=0.25; c=$?
exit $c
