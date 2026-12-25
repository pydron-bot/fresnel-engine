node scripts/lens-flares.mjs storm --tier=phone --only=searchlight,distress; a=$?; node scripts/lens-flares.mjs storm --tier=high --webgpu --only=light-3,sunset,distress; exit $((a+$?))
