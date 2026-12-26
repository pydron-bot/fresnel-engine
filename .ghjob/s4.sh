c=0
t() { local s=$SECONDS; npm run "$@" > /tmp/scratch/$(echo $1 | tr : _).out 2>&1; local r=$?; tail -n 12 /tmp/scratch/$(echo $1 | tr : _).out; if [ $r = 0 ]; then echo "@@ $* passed in $((SECONDS-s)) s"; else echo "@@ $* FAILED ($r) in $((SECONDS-s)) s"; tail -n 60 /tmp/scratch/$(echo $1 | tr : _).out; c=1; fi; }
t build:studio
t test:studio-snapping
t test:studio-lift
t test:studio-first-hour
t test:studio-portability
t test:studio-signals
t test:studio-authoring
t test:studio-touch
exit $c
