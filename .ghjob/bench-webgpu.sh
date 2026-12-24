npm run build:site 2>&1 | tail -3
node scripts/bench.mjs --page=curbside-city --backend=webgpu --tiers=phone --scenarios=idle,combat,chase,fpview,hoodview,chaseview,fpboom,eventview --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=640x360 2>&1 | tail -60
exit ${PIPESTATUS[0]}
