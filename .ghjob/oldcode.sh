git fetch -q --depth=1 origin 543f282875e3a730d2c4af35780a34d36593a6e7
git checkout 543f282875e3a730d2c4af35780a34d36593a6e7 -- src
node scripts/curbside-press.mjs --only hud,runtime --sizes owner --count
