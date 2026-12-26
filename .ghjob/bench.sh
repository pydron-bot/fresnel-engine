set -o pipefail; B=5ecc03f2aca12747dd4f58757ce63758cd3129b5; (git cat-file -e $B 2>/dev/null || git fetch -q --depth=1 origin $B) && git worktree add -q /tmp/base $B && ln -s $PWD/node_modules /tmp/base/node_modules
npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/new/curbside-city --emptyOutDir 2>&1 | tail -4
(cd /tmp/base && npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/old/curbside-city --emptyOutDir 2>&1 | tail -4)
mv /tmp/base/dist/old dist/old; P=/tmp/scratch/rc80/rev-phone/phone.mjs
for b in old new; do echo ok > dist/$b/index.html; done
# (Built like the site's own page: the numbers are counts, and the same script measures both.)
for be in webgl webgpu; do for b in old new; do echo "== $b $be"; timeout 900 node scripts/bench.mjs --page=curbside-city --dist=$PWD/dist/$b --backend=$be --scenarios=idle,chase,fpview,chaseview,fpboom,eventview --tiers=phone --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=640x360 2>&1 | grep -v '…' | cut -c1-230; done; done
for b in old new; do echo "== $b night"; timeout 600 node scripts/bench.mjs --page=curbside-city --dist=$PWD/dist/$b --query=mission=lightsout --backend=webgl --scenarios=night --tiers=phone --quick --ci --budget=0 --viewport=640x360 2>&1 | grep -v '…' | cut -c1-230; done
