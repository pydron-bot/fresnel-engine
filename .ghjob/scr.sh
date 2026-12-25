npx vite build > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
node scripts/curbside-screens.mjs
