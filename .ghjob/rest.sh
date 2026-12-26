code=0
run() { local t=$SECONDS; "$@" > /tmp/scratch/one.out 2>&1; local c=$?; tail -n 25 /tmp/scratch/one.out | cut -c1-400; echo "=== exit $c after $((SECONDS-t)) s: $*"; [ $c = 0 ] || code=1; }
run npm run typecheck
run npm run build
run npm run test:package
run npm run test:external
run npm run build:tether
run npm run test:tether:phone
run npm run test:tether:ui
run npm run test:tether:offline
exit $code
