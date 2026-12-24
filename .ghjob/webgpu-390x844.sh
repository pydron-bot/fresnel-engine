git fetch -q --depth 1 origin main && git checkout -q FETCH_HEAD -- examples src scripts public package.json || exit 8
mkdir -p /tmp/scratch/wide; npm run build:demo > /tmp/scratch/wide/build.log 2>&1 || exit 9
node scripts/bench.mjs --page=curbside-city --backend=webgpu --tiers=phone --scenarios=idle,combat,chase,fpview,hoodview,chaseview,fpboom --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000 --viewport=390x844 --timeout=1500 --out=/tmp/scratch/wide 2>&1 | grep -E 'phone|budget|over|FAIL|fail' | cut -c1-170 | tail -40; exit ${PIPESTATUS[0]}
