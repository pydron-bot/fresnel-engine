git fetch -q --depth=1 origin main; git worktree add -q $PWD/old FETCH_HEAD; cp scripts/curbside-screens/page.ts old/scripts/curbside-screens/page.ts
node /tmp/scratch/sticks/mac/kit/serve.mjs 4555 /tmp/lab.txt /tmp "old=$PWD/old,new=$PWD" & SV=$!
for i in $(seq 60); do curl -s http://localhost:4555/pages | grep -q new= && break; sleep 2; done
timeout 400 node /tmp/scratch/sticks/labtry.mjs; echo "exit $?"; cat /tmp/lab.txt; kill $SV
