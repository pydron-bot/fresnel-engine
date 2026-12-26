. /tmp/scratch/still-review/b.sh
python3 /tmp/scratch/still-review/patch2.py
timeout 3000 node scripts/review-probe.mjs --route=city,sterling --backend=webgpu --quality=low --level=high,medium --size=480x270 --timeout=1500 --query='buildPieces=check' --verbose > /tmp/t.out 2>&1
echo "same $(grep -c '\[buildPieces\] same' /tmp/t.out) cut $(grep -c '\[buildPieces\] same.*(cut)' /tmp/t.out)"
grep '\] \(DIFFERENT\|UNSTEADY\)\|DRAWS\|problem\|on the road\|\] level\|console error\|console warning\|page error\|^  [a-z0-9]' /tmp/t.out | cut -c1-900 | grep -v "|  *asset\| ms   \|ms at most" | sort | uniq -c | head -40; exit 0
