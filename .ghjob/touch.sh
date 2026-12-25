node scripts/curbside-touch.mjs; a=$?
node scripts/curbside-screens.mjs; exit $((a+$?))
