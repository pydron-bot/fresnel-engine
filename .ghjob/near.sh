c=0
t() { local s=$SECONDS; npm run "$@" > /tmp/scratch/$(echo $1 | tr : _).out 2>&1; local r=$?; tail -n 12 /tmp/scratch/$(echo $1 | tr : _).out; if [ $r = 0 ]; then echo "@@ $* passed in $((SECONDS-s)) s"; else echo "@@ $* FAILED ($r) in $((SECONDS-s)) s"; tail -n 60 /tmp/scratch/$(echo $1 | tr : _).out; c=1; fi; }
t test:trees
t test:studio-trees
t test:studio-guards
t test:studio-export
t build:studio
t test:studio-touch
t test:studio-snapping
exit $c
