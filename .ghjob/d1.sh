fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s test:studio-behaviors
run npm run -s test:studio-first-hour
run npm run -s test:studio-snapping
run npm run -s test:studio-lift
run npm run -s test:studio-components
run npm run -s test:studio-shell
run npm run -s test:studio-shell-files
exit $fail
