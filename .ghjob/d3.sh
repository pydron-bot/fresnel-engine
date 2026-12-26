fail=0
run(){ echo "=== $*"; s=$(date +%s); timeout 900 "$@"; c=$?; echo "=== exit $c after $(( $(date +%s) - s )) s: $*"; [ $c = 0 ] || fail=1; }
run npm run -s build
run npm run -s test:package
run npm run -s api
run node scripts/codemod-7.0/build-map.mjs
run git diff --exit-code --stat
run npm run -s test:learning
run npm run -s test:studio-models
run npm run -s test:studio-export
run npm run -s test:studio-project
exit $fail
