npx vite build > /tmp/b.txt 2>&1 || { tail -30 /tmp/b.txt; exit 1; }
node scripts/curbside-beach.mjs --tier=phone --routes=beach,back,inland --budget
