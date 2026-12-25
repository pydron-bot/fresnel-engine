sed -i 's/slice(0, 26)/slice(0, 200)/' scripts/curbside-palmera.mjs
node scripts/curbside-palmera.mjs --events --meshes
