npm run test:relay; a=$?; npm run test:tether:room; b=$?; npm run test:tether:online; c=$?; echo relay $a room $b online $c; node scripts/tether-auth-server.mjs --port 0 2>&1 | tail -8; node -v
