bash /tmp/scratch/rev-travel/build.sh || exit 1
timeout 2900 node scripts/travel-probe.mjs --route=city,lowkey,city --laps=4 --turnback=0.4 --backend=webgpu --pieces=2
