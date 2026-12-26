npm run test:curbside:flares > /tmp/scratch/suite.log 2>&1; a=$?
node scripts/lens-flares.mjs city --tier=phone > /tmp/scratch/city-phone-gl.log 2>&1; b=$?
node scripts/lens-flares.mjs city --tier=medium --only=sun,oncoming,oncoming-rain,lamp-stands,lamp-down,above > /tmp/scratch/city-medium-gl.log 2>&1; c=$?
node scripts/lens-flares.mjs storm --tier=medium > /tmp/scratch/storm-medium-gl.log 2>&1; d=$?
echo "suite $a, city phone $b, city medium $c, storm medium $d"; exit $((a+b+c+d))
