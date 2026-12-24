cd /tmp/scratch/tether-land/picture
O=/tmp/scratch/tether-land/shots
cp ../probes/*.mjs scripts/zz/
timeout 200 node scripts/zz/tac.mjs --dist=$O/dist --out=$O
timeout 200 node scripts/zz/turn.mjs --dist=$O/dist --out=$O
timeout 900 node scripts/zz/look.mjs --dist=$O/dist --out=$O --tag=new --size=640x360 --tier=high --backend=webgpu --maps=yard,nightfall,basin --play
timeout 500 node scripts/zz/look.mjs --dist=$O/dist --out=$O --tag=new --size=640x360 --tier=high --backend=webgl --maps=yard,rift
