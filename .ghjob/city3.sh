node scripts/lens-flares.mjs city --tier=phone; a=$?; node scripts/lens-flares.mjs city --tier=high --webgpu --only=sun,sun-half,sun-hidden,oncoming,lights-out,above; exit $((a+$?))
