npm run test:curbside:flares > /tmp/scratch/suite.log 2>&1; a=$?; node scripts/lens-flares.mjs city --tier=phone > /tmp/scratch/city-phone-gl.log 2>&1; b=$?
node scripts/lens-flares.mjs city --tier=medium --only=sun,oncoming,oncoming-near,oncoming-rain,lights-out,lamp-stands,lamp-down,above > /tmp/scratch/city-medium-gl.log 2>&1; c=$?
for f in suite city-phone-gl city-medium-gl; do echo "== $f"; grep -hE "^[a-z0-9-]+ \{|glare|pipelines" /tmp/scratch/$f.log | cut -c1-300; done; echo "suite $a phone $b medium $c"; exit $((a+b+c))
