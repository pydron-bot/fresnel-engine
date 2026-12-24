set -e
mkdir -p /tmp/scratch/travel/gh14
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --stars=3 --backend=webgl --laps=1 --query=view=chase --route=city,sterling,city --json=/tmp/scratch/travel/gh14/policegl.json
