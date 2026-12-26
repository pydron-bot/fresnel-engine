npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 3200 node scripts/travel-probe.mjs --route=sterling,palmera --tier=medium --backend=webgpu --own --query='buildPieces=check&rain=1&hour=23' --timeout=2400 --size=320x180 --verbose > /tmp/t.out 2>&1; c=$?
echo "same $(grep -c '\[buildPieces\] same' /tmp/t.out) cut $(grep -c '\[buildPieces\] same.*(cut)' /tmp/t.out)"
grep '\] \(DIFFERENT\|UNSTEADY\)' /tmp/t.out | cut -c1-500 | sort | uniq -c | head -30
grep -i 'destroyed\|validation\|GL_INVALID\|console error\|console warning\|page error' /tmp/t.out | cut -c1-400 | sort | uniq -c | head -20
grep "^\[[0-9]* s\]\|problem\|^  [a-z]* to\|Every\|not there" /tmp/t.out | cut -c1-600; exit $c
