fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s typecheck
run npx vitest run --shard=1/3
run npx vitest run --shard=2/3
run npx vitest run --shard=3/3
exit $fail
