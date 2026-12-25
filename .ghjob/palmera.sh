node scripts/lens-flares.mjs palmera --tier=phone; a=$?; node scripts/lens-flares.mjs city --tier=phone --webgpu --only=oncoming,sun,above; exit $((a+$?))
