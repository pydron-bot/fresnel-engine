fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s test:studio-snapping
run npm run -s test:studio-lift
run npm run -s test:studio-behaviors
run npm run -s test:studio-components
exit $fail
