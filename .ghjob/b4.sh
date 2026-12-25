npx vite build > /tmp/scratch-build.txt 2>&1 || { tail -30 /tmp/scratch-build.txt; exit 1; }
rc=0; run() { echo "@@ $*"; "$@" || rc=1; }
run node /tmp/scratch/blackout/play.mjs --backend=webgl --tier=high --what=mission --out=/tmp/pics1
run node /tmp/scratch/blackout/play.mjs --backend=webgpu --tier=phone --what=mission --out=/tmp/pics2
exit $rc
