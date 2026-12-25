R=$PWD; git cat-file -e 008f7801c82411112790373476158a5b70c025d1 2>/dev/null || git fetch -q --depth=1 origin 008f7801c82411112790373476158a5b70c025d1; git worktree add -q /tmp/base 008f7801c82411112790373476158a5b70c025d1; ln -s $R/node_modules /tmp/base/node_modules
(npm run build:demo > /tmp/new.txt 2>&1 || tail -20 /tmp/new.txt) & (cd /tmp/base && npm run build:demo > /tmp/old.txt 2>&1 || tail -20 /tmp/old.txt) & wait
cd /tmp/base
echo "== rc.74 against the approved pictures"; node scripts/visual/run.mjs --backend=webgpu --only=curbside --out=/tmp/v0 | cut -c1-300
echo "== (rc.74's own as the measure)"; node scripts/visual/run.mjs --backend=webgpu --only=curbside --out=/tmp/v1 --approve=all | tail -2
echo "== this branch against rc.74"; node scripts/visual/run.mjs --backend=webgpu --only=curbside --dist=$R/dist-demo --out=/tmp/v2 | cut -c1-300
echo "== this branch against the approved pictures"; cd $R; node scripts/visual/run.mjs --backend=webgpu --only=curbside --out=/tmp/v3 | cut -c1-300
exit 0
