npm run test:curbside:flares > /tmp/scratch/suite.log 2>&1; a=$?; node scripts/lens-flares.mjs city --tier=phone > /tmp/scratch/phone.log 2>&1; b=$?
for f in suite phone; do echo "== $f"; grep -hE "^[a-z0-9-]+ \{|glare|pipelines|shouldn" /tmp/scratch/$f.log | cut -c1-300; done; echo "suite $a phone $b"; exit $((a+b))
