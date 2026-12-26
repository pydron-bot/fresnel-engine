c=0; for f in controls orchard forest dense; do node scripts/tree-$f-smoke.mjs && echo "@@ $f ok" || { echo "@@ $f FAILED"; c=1; }; done; exit $c
