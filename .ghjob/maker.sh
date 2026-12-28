npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
r=0
node scripts/curbside-maker.mjs || { echo "FAILED maker"; r=1; }
node scripts/curbside-maker.mjs --models || { echo "FAILED maker --models"; r=1; }
node scripts/curbside-studio.mjs || { echo "FAILED studio"; r=1; }
exit $r
