A="--query=map=northridge --backend=webgpu --load-builds=455 --load-pipelines=300 --tiers=high --scenarios=idle,combat,chase --quick --ci --budget=0 --viewport=640x360"
npm run build:site > /tmp/scratch/build.txt 2>&1 || { tail -50 /tmp/scratch/build.txt; exit 1; }
echo "== branch"; node scripts/bench.mjs --page=curbside-city $A; r=$?
git fetch -q --depth=1 origin wip/richer2 && git checkout -q -f FETCH_HEAD && npm run build:site > /tmp/scratch/build2.txt 2>&1
echo "== base"; node scripts/bench.mjs --page=curbside-city $A
exit $r
