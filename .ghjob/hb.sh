npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
run() { v=$1; m=$2; shift 2; echo "## $v $m $*"; timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/$v --page=/index.html --map=$m --town --profile --label=$v --list=30 --top=14 "$@" 2>&1 | cut -c1-330; }
run head lowkey
run head palmera
run head sterling --backend=webgl --seconds=170
exit 0
