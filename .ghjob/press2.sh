r=0
node scripts/curbside-press.mjs --only hud --sizes home,homeowner,hometiny,short || r=1
node scripts/curbside-press.mjs --only menus,runtime --sizes owner,small || r=1
exit $r
