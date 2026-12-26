fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s test:studio-behaviors
run npm run -s test:studio-first-hour
run npm run -s test:studio-shell-files
run npm run -s test:studio-shell
run node /tmp/scratch/studio4/people/people.mjs phone died heard
run node /tmp/scratch/studio4/people/people.mjs phone slow
run node /tmp/scratch/studio4/people/people.mjs desktop tool finish
exit $fail
