npx vite --port 5199 --strictPort --host 127.0.0.1 > /tmp/scratch/vite.out 2>&1 &
sleep 8
GAME_BASE=http://127.0.0.1:5199/ timeout 1500 node scripts/curbside-race.mjs
