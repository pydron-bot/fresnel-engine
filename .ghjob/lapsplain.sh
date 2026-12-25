bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 2900 node scripts/travel-probe.mjs --route=city,lowkey,city --laps=3 --backend=webgpu --pieces=2
