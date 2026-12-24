git fetch -q --depth=1 origin main; git worktree add -q $PWD/old FETCH_HEAD; cp scripts/curbside-screens/page.ts old/scripts/curbside-screens/page.ts
node /tmp/scratch/sticks/mac/kit/serve.mjs 4555 /tmp/lab.txt /tmp "old=$PWD/old,new=$PWD" & SV=$!
curl -s --retry 20 --retry-connrefused --retry-delay 2 http://localhost:4555/pages; echo; sleep 6
timeout 400 node /tmp/scratch/sticks/labtry.mjs; echo "exit $?"; cat /tmp/lab.txt; kill $SV
