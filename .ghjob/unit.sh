set -o pipefail; code=0; mkdir -p /tmp/scratch/out; run() { local n=$1; shift; echo "=== $n: $*"; local t=$SECONDS; if "$@" > /tmp/scratch/out/$n.log 2>&1; then echo "=== $n ok $((SECONDS-t))s"; else echo "=== $n FAILED $((SECONDS-t))s"; code=1; fi; tail -n ${T:-25} /tmp/scratch/out/$n.log | cut -c1-400; }
run typecheck npm run typecheck
run api node scripts/api/build.mjs --check
for s in 1 2 3; do run unit$s npm test -- --shard=$s/3; grep -E 'FAIL|AssertionError|✗|×' /tmp/scratch/out/unit$s.log | head -40; done
run build npm run build
run package npm run test:package
run relay npm run test:relay
run room npm run test:tether:room
run online npm run test:tether:online
exit $code
