npx vite build > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
node scripts/visual/run.mjs --only=curbside-northpass,curbside-palmera,curbside-city --backend=both
