fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s test:studio-teamwork
run npm run -s test:studio-ui
run npm run -s test:studio-recovery
run npm run -s test:studio-portability
run npm run -s test:studio-signals
exit $fail
