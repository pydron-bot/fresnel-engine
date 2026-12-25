bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 1500 node scripts/travel-probe.mjs --route=city,lowkey,northridge,city --laps=2 --menu --backend=webgpu --pieces=2
timeout 1200 node scripts/travel-probe.mjs --route=city,lowkey,city --laps=3 --old --backend=webgpu --pieces=2
