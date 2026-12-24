set -e
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --tier=high --query=view=chase --route=city,sterling --json=/tmp/scratch/travel/gh13/high.json
