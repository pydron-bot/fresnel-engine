set -e
mkdir -p /tmp/scratch/travel/gh14
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --backend=webgl --route=city,sterling,city,lowkey,northridge,lowkey,city --json=/tmp/scratch/travel/gh14/webgl.json
