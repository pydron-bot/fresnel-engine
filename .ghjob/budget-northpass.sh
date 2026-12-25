node scripts/curbside-northpass.mjs --budget & a=$!
node scripts/curbside-northpass.mjs --budget --webgpu; b=$?
wait $a; exit $(($? + b))
