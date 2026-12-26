code=0
run() { echo "=== $*"; local s=$SECONDS; "$@" > /tmp/scratch/out.txt 2>&1; local c=$?; tail -n 40 /tmp/scratch/out.txt | cut -c1-400; echo "=== exit $c after $((SECONDS-s)) s: $*"; [ $c = 0 ] || code=1; }
mkdir -p /tmp/scratch
run npm run typecheck
run npm run build
run npm run test:package
run npm run test:external
run npm run build:tether
run npm run test:tether:phone
run npm run test:tether:ui
run npm run test:tether:offline
exit $code
