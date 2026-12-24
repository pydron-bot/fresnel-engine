set -e
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
rm /tmp/scratch/build.log
node scripts/travel-probe.mjs --size=320x180 --timeout=900 --tier=phone --backend=webgpu --route=city,lowkey,northridge,lowkey,city,sterling --pieces=60 2>&1 | cut -c1-600
