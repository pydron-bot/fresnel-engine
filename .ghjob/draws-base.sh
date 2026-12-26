git checkout -q e60b7c6 -- src examples || exit 1; . /tmp/scratch/still-review/b.sh
python3 /tmp/scratch/still-review/patch2.py; python3 /tmp/scratch/still-review/patch3.py
timeout 1500 node scripts/review-probe.mjs --route=city,sterling --backend=webgpu > /tmp/t.out 2>&1; grep 'DRAWS\|problem\|on the road\|^  [a-z0-9]' /tmp/t.out | cut -c1-2500 | grep -v " ms   \|ms at most" | head -30; exit 0
