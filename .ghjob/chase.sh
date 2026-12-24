set -e
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --query=view=chase --route=city,sterling,city,lowkey,northridge,lowkey,city --json=/tmp/scratch/travel/gh13/chase.json
