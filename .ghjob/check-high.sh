npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 3200 node scripts/travel-probe.mjs --route=city,lowkey --quality=high --backend=webgpu --own --query='buildPieces=check' --timeout=2400 --size=320x180 --verbose > /tmp/t.out 2>&1; c=$?
echo "same $(grep -c '\[buildPieces\] same' /tmp/t.out) renumbered $(grep -c '\[buildPieces\] same, renumbered' /tmp/t.out) cut $(grep -c '\[buildPieces\] same.*(cut)' /tmp/t.out)"
grep '\] \(DIFFERENT\|UNSTEADY\|same, renumbered\)' /tmp/t.out | cut -c1-600 | sort | uniq -c | head -30
grep -i 'destroyed\|validation\|GL_INVALID\|console error\|console warning\|page error' /tmp/t.out | cut -c1-400 | sort | uniq -c | head -20
grep "^\[[0-9]* s\]\|problem\|^  [a-z]* to\|Every\|not there" /tmp/t.out | cut -c1-600; exit $c
