npm run build:demo > /tmp/scratch/build.txt 2>&1 || { tail -40 /tmp/scratch/build.txt; exit 1; }
node scripts/travel-probe.mjs --backend=webgpu --tier=phone --route=city,lowkey,palmera,sterling,city --save
