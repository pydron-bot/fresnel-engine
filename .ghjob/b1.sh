fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s test:studio-missions
run npm run -s test:studio-stories
run npm run -s test:studio-motion
exit $fail
