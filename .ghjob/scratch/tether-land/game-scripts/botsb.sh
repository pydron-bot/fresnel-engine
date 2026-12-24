git fetch -q origin main; git worktree add -q --detach /tmp/basewt 05f023efb50cd1dff4ccdd21f540f45e04326de6 && ln -s $PWD/node_modules /tmp/basewt/node_modules
cp /tmp/scratch/tether-land/game-scripts/bots.test.ts tests/tethered/zzbots.test.ts; cp /tmp/scratch/tether-land/game-scripts/bots.test.ts /tmp/basewt/tests/tethered/zzbots.test.ts
for m in deepcut smelter railhead; do
 (cd /tmp/basewt && MAPID=$m npx vitest run tests/tethered/zzbots.test.ts --disable-console-intercept 2>&1 | grep -E "BOTS|rror|✗|FAIL" | sed 's/^/OLD /' | cut -c1-1800) > /tmp/old-$m.out 2>&1 &
 (MAPID=$m npx vitest run tests/tethered/zzbots.test.ts --disable-console-intercept 2>&1 | grep -E "BOTS|rror|✗|FAIL" | sed 's/^/NEW /' | cut -c1-1800) > /tmp/new-$m.out 2>&1 &
done; wait; cat /tmp/old-*.out /tmp/new-*.out
