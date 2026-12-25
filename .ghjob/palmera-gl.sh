time node scripts/curbside-palmera.mjs --events; a=$?; node scripts/curbside-palmera.mjs --budget; b=$?; echo "events $a budget $b"; exit $((a+b))
