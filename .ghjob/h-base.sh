git fetch -q --depth 1 origin wip/next-land
git checkout -q FETCH_HEAD -- src examples
npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgl --out=/tmp/vd
