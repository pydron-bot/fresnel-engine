git checkout -q e60b7c6 -- src examples || exit 1
. /tmp/scratch/still-review/b.sh
timeout 1500 node scripts/review-probe.mjs --route=city,sterling --backend=webgpu --review=0.42,0.48,0.55,0.62 --only > /tmp/t.out 2>&1; show /tmp/t.out; exit 0
