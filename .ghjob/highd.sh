python3 /tmp/scratch/still-review/dbg.py || exit 1
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 3200 node scripts/travel-probe.mjs --route=city,lowkey --quality=high --backend=webgpu --own --query='buildPieces=check' --timeout=2400 --size=320x180 --verbose > /tmp/t.out 2>&1
echo "same $(grep -c '\[buildPieces\] same' /tmp/t.out) cut $(grep -c '\[buildPieces\] same.*(cut)' /tmp/t.out)"
grep '\] \(DIFFERENT\|UNSTEADY\)\|\[RV' /tmp/t.out | cut -c1-600 | head -200; exit 0
