npm run build:site > /tmp/scratch/site.txt 2>&1 || exit 1
one(){ node scripts/bench.mjs --page=curbside-city --query=map=northridge --backend=$1 --load-builds=$2 --load-pipelines=$3 --tiers=high --scenarios=idle,combat,chase --quick --ci --budget=0 --viewport=640x360; }
echo "== branch webgpu"; one webgpu 455 300; a=$?; echo "== branch webgl"; one webgl 530 330; b=$?
git fetch -q --depth=1 origin wip/richer2 && git checkout -q -f FETCH_HEAD && npm run build:site > /tmp/scratch/site2.txt 2>&1
echo "== base webgpu $(git rev-parse --short HEAD)"; one webgpu 455 300; echo "== base webgl"; one webgl 530 330
exit $((a+b))
