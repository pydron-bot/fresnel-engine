npm run -s build:demo > /tmp/b.txt 2>&1 || { tail -40 /tmp/b.txt; exit 1; }
node scripts/smoke.mjs --only=feature-liquids
