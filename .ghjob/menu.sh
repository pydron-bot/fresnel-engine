set -e
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --menu --route=city,lowkey,northridge,sterling,city --json=/tmp/scratch/travel/gh13/menu.json
