node scripts/curbside-northpass.mjs --budget; a=$?; node scripts/curbside-northpass.mjs --budget --webgpu; b=$?; echo "gl $a gpu $b"; exit $((a+b))
