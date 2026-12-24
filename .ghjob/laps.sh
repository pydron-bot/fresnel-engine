set -e
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --laps=5 --route=city,lowkey,city --json=/tmp/scratch/travel/gh13/laps.json
