node scripts/curbside-screens.mjs; a=$?; npm run -s typecheck; exit $((a+$?))
