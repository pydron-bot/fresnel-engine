c=0
t() { local s=$SECONDS; npm run "$@" > /tmp/scratch/$(echo $1 | tr : _).out 2>&1; local r=$?; tail -n 12 /tmp/scratch/$(echo $1 | tr : _).out; if [ $r = 0 ]; then echo "@@ $* passed in $((SECONDS-s)) s"; else echo "@@ $* FAILED ($r) in $((SECONDS-s)) s"; tail -n 60 /tmp/scratch/$(echo $1 | tr : _).out; c=1; fi; }
npm test -- --shard=3/3 2>&1 | grep -v '✓' | tail -60; [ ${PIPESTATUS[0]} = 0 ] || c=1
t build
t test:package
t build:learn
t build:games
exit $c
