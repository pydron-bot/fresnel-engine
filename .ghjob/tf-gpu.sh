set -o pipefail
sed -i 's|slice(0, 500)|slice(0, 5000)|' scripts/travel-probe.mjs
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
timeout 1500 node scripts/travel-probe.mjs --route=city,lowkey --backend=webgpu --own --query='buildPieces=check' --verbose > /tmp/t.out 2>&1; code=$?
grep -c '\[buildPieces\] same' /tmp/t.out; grep '\[buildPieces\] \(DIFFERENT\|UNSTEADY\|ZZ\)' /tmp/t.out | cut -c1-6000
exit $code
