fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s test:studio-worlds
run npm run -s test:studio-export
run npm run -s test:studio-project
run npm run -s test:studio-touch
run npm run -s test:studio-authoring
exit $fail
