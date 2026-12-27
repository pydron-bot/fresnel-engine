npx vite build > /tmp/scratch/build.txt 2>&1 || { tail -30 /tmp/scratch/build.txt; exit 1; }
node scripts/visual/run.mjs --only=curbside-city,curbside-northridge,curbside-palmera --backend=both; echo "visual exit $?"
