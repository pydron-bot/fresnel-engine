npm run build:demo > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
REGIONS=northridge,sterling,northpass,palmera npm run test:curbside:regions; a=$?
npm run test:curbside:studio; b=$?
npm run test:lighting; c=$?
echo "regions $a studio $b lighting $c"; exit $((a+b+c))
