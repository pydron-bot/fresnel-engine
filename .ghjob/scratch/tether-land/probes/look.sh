cd /tmp/scratch/tether-land/picture
O=/tmp/scratch/tether-land/shots
[ -f $O/dist/index.html ] || npx vite build --config vite.tether.config.ts --outDir $O/dist 2>&1 | tail -2
mkdir -p scripts/zz; cp ../probes/*.mjs scripts/zz/
timeout 400 node scripts/zz/look.mjs --dist=$O/dist --out=$O --tag=new --size=844x390 --touch --tier=phone --backend=webgl --maps=yard,nightfall,deepcut --play
timeout 700 node scripts/zz/look.mjs --dist=$O/dist --out=$O --tag=new --tier=high --backend=webgpu --maps=yard,nightfall,basin,rift
