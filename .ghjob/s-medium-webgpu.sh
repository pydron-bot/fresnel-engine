git fetch -q origin main; git worktree add -q /tmp/mainsrc FETCH_HEAD; ln -s $PWD/node_modules /tmp/mainsrc/node_modules
D=/tmp/scratch/streets-check
(cd /tmp/mainsrc && node $D/shaders.mjs --cache=/tmp/vc1 --tier=medium --backend=webgpu --map=northridge --out=/tmp/a.js1) || exit 3
node $D/shaders.mjs --cache=/tmp/vc2 --tier=medium --backend=webgpu --map=northridge --out=/tmp/b.js1 || exit 4
node $D/cmp.mjs /tmp/a.js1 /tmp/b.js1
