npx vite build > /tmp/scratch-build.txt 2>&1 || { tail -30 /tmp/scratch-build.txt; exit 1; }
rc=0; run() { echo "@@ $*"; "$@" || rc=1; }
run node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --draw-budget=165 --tri-budget=310000 --tiers=phone --backend=both --scenarios=night,idle,chase --query="mission=lightsout"
run node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --draw-budget=165 --tri-budget=310000 --tiers=phone --backend=both --scenarios=night,idle --query=map=lowkey
run node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --draw-budget=165 --tri-budget=310000 --tiers=phone --backend=both --scenarios=night,idle --query=map=palmera
exit $rc
