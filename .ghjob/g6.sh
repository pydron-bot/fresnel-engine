set -o pipefail
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 1700 node scripts/travel-probe.mjs --route=northridge,northpass --backend=webgpu --own --query='buildPieces=check&instanceTwins=check' --pieces=14 --verbose > /tmp/t.out 2>&1; code=$?
echo "same: $(grep -c '\[buildPieces\] same' /tmp/t.out), of them cut: $(grep -c '\[buildPieces\] same.*(cut)' /tmp/t.out); twins same: $(grep -c '\[instanceTwins\] same' /tmp/t.out)"
grep '\] \(DIFFERENT\|UNSTEADY\)' /tmp/t.out | cut -c1-600 | sort | uniq -c
grep -i 'destroyed\|validation\|GL_INVALID\|console error\|console warning' /tmp/t.out | cut -c1-300 | sort | uniq -c | head -20
grep "^\[[0-9]* s\]\|(ahead)\|prewarm\|rehears\|at most\|rror\|left:" /tmp/t.out | cut -c1-700
exit $code
