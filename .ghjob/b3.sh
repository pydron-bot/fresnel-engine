npx vite build > /tmp/scratch-build.txt 2>&1 || { tail -30 /tmp/scratch-build.txt; exit 1; }
rc=0; run() { echo "@@ $*"; "$@" || rc=1; }
run node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --tiers=high --backend=both --scenarios=night --query="mission=lightsout"
run node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --tiers=high --backend=webgpu --scenarios=night --query=map=palmera
exit $rc
