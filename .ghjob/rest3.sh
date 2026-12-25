node scripts/lens-flares.mjs storm --tier=phone; a=$?; node scripts/lens-flares.mjs palmera --tier=high; b=$?; node scripts/lens-flares.mjs city --tier=medium --only=oncoming,sun; exit $((a+b+$?))
