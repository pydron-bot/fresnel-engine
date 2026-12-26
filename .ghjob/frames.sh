set -o pipefail; B=1d4b2c61bb8930ce19a0e0828ffb16191345389e; git fetch -q --depth=1 origin $B && git worktree add -q /tmp/base $B && ln -s $PWD/node_modules /tmp/base/node_modules
npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/new/curbside-city --emptyOutDir 2>&1 | tail -1
(cd /tmp/base && npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/old/curbside-city --emptyOutDir 2>&1 | tail -1)
mv /tmp/base/dist/old dist/old; P=/tmp/scratch/review-cost/perf.mjs
for k in webgl webgpu; do node $P --dist=dist/new --label=new --backend=$k --scenes=frames --slow=1 2>&1; done; node $P --dist=dist/old --label=old --backend=webgl --scenes=frames --slow=1 2>&1
