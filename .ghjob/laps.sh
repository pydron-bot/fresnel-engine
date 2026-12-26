set -o pipefail; B=5ecc03f2aca12747dd4f58757ce63758cd3129b5; (git cat-file -e $B 2>/dev/null || git fetch -q --depth=1 origin $B) && git worktree add -q /tmp/base $B && ln -s $PWD/node_modules /tmp/base/node_modules
npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/new/curbside-city --emptyOutDir 2>&1 | tail -4
(cd /tmp/base && npx vite build --config vite.curbside.config.ts --outDir $PWD/dist/old/curbside-city --emptyOutDir 2>&1 | tail -4)
mv /tmp/base/dist/old dist/old; P=/tmp/scratch/rc80/rev-phone/phone.mjs
O="--size=320x180 --own --menu --laps=5 --route=city,lowkey,palmera,city --query=view=chase&hour=22 --timeout=600"
mkdir -p /tmp/base/dist; cp -r dist/old /tmp/base/dist/old
for be in webgl webgpu; do echo "== old $be"; (cd /tmp/base && timeout 800 node scripts/travel-probe.mjs $O --backend=$be --dir=dist/old 2>&1 | grep "crossings\|problem\|grew\|Every\|rror" | cut -c1-420); echo "== new $be"; timeout 800 node scripts/travel-probe.mjs $O --backend=$be --dir=dist/new 2>&1 | grep "crossings\|problem\|grew\|Every\|picture:\|rror" | cut -c1-420; done
