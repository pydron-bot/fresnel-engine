npx vite build > /tmp/scratch-build.txt 2>&1 || { tail -30 /tmp/scratch-build.txt; exit 1; }
rc=0; run() { echo "@@ $*"; "$@" || rc=1; }
run node /tmp/scratch/blackout/play.mjs --backend=webgpu --tier=high --what=leave --out=/tmp/pics1
run node scripts/travel-probe.mjs --route=city,lowkey,city --tier=high --backend=webgpu
exit $rc
