c=0; node scripts/build-studio-cli.mjs; for f in trees guards; do node scripts/studio-$f-smoke.mjs && echo "@@ $f ok" || { echo "@@ $f FAILED"; c=1; }; done; exit $c
