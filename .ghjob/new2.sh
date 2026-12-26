c=0
t() { local s=$SECONDS; npm run "$@"; local r=$?; echo "@@ $1 exit $r in $((SECONDS-s)) s"; [ $r = 0 ] || c=1; }
for f in controls orchard forest dense; do s=$SECONDS; node scripts/tree-$f-smoke.mjs; r=$?; echo "@@ tree-$f exit $r in $((SECONDS-s)) s"; [ $r = 0 ] || c=1; done
exit $c
