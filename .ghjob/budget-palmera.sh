node scripts/curbside-palmera.mjs --budget & a=$!
node scripts/curbside-palmera.mjs --budget --webgpu; b=$?
wait $a; exit $(($? + b))
