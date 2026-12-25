r=0
node scripts/curbside-press.mjs || r=1
node scripts/curbside-touch.mjs || r=1
npm run -s test:curbside:screens || r=1
exit $r
