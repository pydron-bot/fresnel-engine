c=0
t() { local s=$SECONDS; npm run "$@" > /tmp/scratch/$(echo $1 | tr : _).out 2>&1; local r=$?; tail -n 12 /tmp/scratch/$(echo $1 | tr : _).out; if [ $r = 0 ]; then echo "@@ $* passed in $((SECONDS-s)) s"; else echo "@@ $* FAILED ($r) in $((SECONDS-s)) s"; tail -n 60 /tmp/scratch/$(echo $1 | tr : _).out; c=1; fi; }
t typecheck; node scripts/api/build.mjs --check || c=1; node scripts/codemod-7.0/build-map.mjs --check || c=1
npm test -- --shard=1/3 2>&1 | grep -v '✓' | tail -60; [ ${PIPESTATUS[0]} = 0 ] || c=1
exit $c
