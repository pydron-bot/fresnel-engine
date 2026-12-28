npx vite build > /tmp/scratch/build.log 2>&1 || { tail -40 /tmp/scratch/build.log; exit 1; }
node scripts/smoke.mjs --only=feature-scans
