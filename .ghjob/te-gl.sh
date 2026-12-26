set -o pipefail
[ "head" = head ] || git checkout -q head -- src examples
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 2400 node scripts/travel-probe.mjs --route=lowkey,northridge,lowkey --backend=webgl --own --query='buildPieces=check' --pieces=14 --verbose > /tmp/scratch/t.out 2>&1; code=$?
grep -c '\[buildPieces\] same' /tmp/scratch/t.out; grep '\[buildPieces\] \(DIFFERENT\|UNSTEADY\)' /tmp/scratch/t.out | sort | uniq -c
grep -v '\[buildPieces\] same' /tmp/scratch/t.out | grep -v 'console info\|console log' | cut -c1-900
exit $code
