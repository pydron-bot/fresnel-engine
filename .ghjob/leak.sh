set -o pipefail; B=5ecc03f2aca12747dd4f58757ce63758cd3129b5; (git cat-file -e $B 2>/dev/null || git fetch -q --depth=1 origin $B) && git worktree add -q /tmp/base $B && ln -s $PWD/node_modules /tmp/base/node_modules
npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/new/curbside-city --emptyOutDir 2>&1 | tail -4
(cd /tmp/base && npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/old/curbside-city --emptyOutDir 2>&1 | tail -4)
mv /tmp/base/dist/old dist/old; P=/tmp/scratch/rc80/rev-phone/phone.mjs
for b in old new; do timeout 900 node $P --dist=dist/$b --label=$b --backend=webgl --scenes=leak 2>&1; done; timeout 900 node $P --dist=dist/new --label=new --backend=webgpu --scenes=leak 2>&1; timeout 500 node $P --dist=dist/new --label=new --backend=webgl --scenes=hold 2>&1; timeout 500 node $P --dist=dist/new --label=new --backend=webgpu --scenes=hold 2>&1
