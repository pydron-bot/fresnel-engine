V="npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir"
$V /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
cp scripts/curbside-beach.mjs /tmp/cb.mjs
H=$(git rev-parse HEAD)
for v in "old fd528305e050672bacda8cc65c03e369337d89b0" "main 9a26bbe4f5dd44f3b2e3da8a9db624e9c65b2a41"; do set -- $v
  git fetch -q --depth=1 origin $2 && git checkout -qf FETCH_HEAD && git log -1 --format=%h
  $V /tmp/$1 > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
done
git checkout -qf $H; cp /tmp/cb.mjs scripts/curbside-beach.mjs
run() { v=$1; m=$2; shift 2; echo "## $v $m $*"; timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/$v --page=/index.html --map=$m --town --profile --label=$v --list=14 --top=14 "$@" 2>&1 | cut -c1-330; }
all() { for v in old main head; do run $v "$@"; done; }
for r in "city sterling" "sterling city" "sterling palmera"; do set -- $r; for v in main head; do
  echo "## $v $1 $2"; timeout 400 node scripts/curbside-beach.mjs --dir=/tmp/$v --page=/index.html --map=$1 --cross=$2 --profile 2>&1 | grep "CROSSING\|over 33:\|another place"; done; done
exit 0
