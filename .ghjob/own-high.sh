python3 /tmp/scratch/still-mend/own.py || exit 1
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 3200 node scripts/travel-probe.mjs --route=city,lowkey --quality=high --backend=webgpu --lose --own --query='buildPieces=check' --timeout=2400 --size=320x180 --verbose > /tmp/t.out 2>&1
echo "same $(grep -c '\[buildPieces\] same' /tmp/t.out)"; grep '\[USED\]\|DIFFERENT\|MOVED\|UNSTEADY\|^\[[0-9]* s\]\|problem\|page error' /tmp/t.out | cut -c1-400; exit 0
