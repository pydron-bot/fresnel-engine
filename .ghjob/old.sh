set -e
npx vite build 2>&1 | tail -1
P="node scripts/travel-probe.mjs --size=256x144 --timeout=600"
$P --old --route=city,lowkey,city; $P --turnback=0.2,0.6 --route=city,lowkey
