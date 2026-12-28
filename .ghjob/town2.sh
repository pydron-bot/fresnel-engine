npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
r=0
node scripts/curbside-studio.mjs || { echo "FAILED studio"; r=1; }
node scripts/curbside-fields.mjs || { echo "FAILED fields"; r=1; }
node scripts/curbside-jobs.mjs || { echo "FAILED jobs"; r=1; }
node scripts/curbside-jobs.mjs --city || { echo "FAILED jobs --city"; r=1; }
exit $r
