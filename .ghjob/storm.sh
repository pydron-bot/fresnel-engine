node scripts/lens-flares.mjs storm --tier=phone; a=$?; node scripts/lens-flares.mjs storm --tier=phone --webgpu; exit $((a+$?))
