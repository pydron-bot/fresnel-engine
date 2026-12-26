set -o pipefail; B=1d4b2c61bb8930ce19a0e0828ffb16191345389e; git fetch -q --depth=1 origin $B && git worktree add -q /tmp/base $B && ln -s $PWD/node_modules /tmp/base/node_modules
npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/new/curbside-city --emptyOutDir 2>&1 | tail -1
(cd /tmp/base && npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/old/curbside-city --emptyOutDir 2>&1 | tail -1)
mv /tmp/base/dist/old dist/old; P=/tmp/scratch/review-cost/perf.mjs
for i in 1 2; do for b in old new; do node $P --dist=dist/$b --label=$b --map=palmera --scenes=js 2>&1; done; done; node $P --dist=dist/new --label=new --scenes=stuck
