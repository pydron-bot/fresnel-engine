c=0
t() { local s=$SECONDS; npm run "$@"; local r=$?; echo "@@ $1 exit $r in $((SECONDS-s)) s"; [ $r = 0 ] || c=1; }
export CHECK_RESULTS=test-results
t test:studio-picking; t test:studio-export; t test:studio-trees; t test:studio-guards; t test:studio-rescue
exit $c
