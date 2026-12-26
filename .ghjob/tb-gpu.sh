set -o pipefail
[ "e60b7c6" = head ] || git checkout -q e60b7c6 -- src examples
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 2400 node scripts/travel-probe.mjs --route=city,sterling,city --backend=webgpu --own --query='' --pieces=14  > /tmp/scratch/t.out 2>&1; code=$?
grep -c '\[buildPieces\] same' /tmp/scratch/t.out; grep '\[buildPieces\] DIFFERENT' /tmp/scratch/t.out | sort | uniq -c
grep -v '\[buildPieces\] same' /tmp/scratch/t.out | grep -v 'console info\|console log' | cut -c1-900
exit $code
