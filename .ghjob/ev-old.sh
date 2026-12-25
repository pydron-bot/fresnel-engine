git fetch --depth=1 origin main && git checkout -f FETCH_HEAD && git log --oneline -1
sed -i 's/slice(0, 26)/slice(0, 200)/' scripts/curbside-palmera.mjs
node scripts/curbside-palmera.mjs --events --meshes
