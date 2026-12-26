code=0
run() { echo "=== $*"; local s=$SECONDS; "$@" > /tmp/out.txt 2>&1; local c=$?; tail -n 40 /tmp/out.txt | cut -c1-400; echo "=== exit $c after $((SECONDS-s)) s: $*"; [ $c = 0 ] || code=1; }
run npm run typecheck
run npm run build:demo
run npm run test:curbside:sound
run npm run test:curbside:sound -- --webgl
run npm run test:sound-space
run node scripts/smoke.mjs --only=feature-sound-space
run npm run test:learning
exit $code
