node scripts/lens-flares.mjs city --tier=phone --webgpu > /tmp/scratch/city-phone-gpu.log 2>&1; a=$?
node scripts/lens-flares.mjs storm --tier=phone --webgpu > /tmp/scratch/storm-phone-gpu.log 2>&1; b=$?
node scripts/lens-flares.mjs storm --tier=high --webgpu > /tmp/scratch/storm-high-gpu.log 2>&1; c=$?
echo "city phone $a, storm phone $b, storm high $c"; exit $((a+b+c))
