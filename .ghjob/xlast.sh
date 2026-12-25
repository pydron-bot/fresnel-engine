set -x
V="npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir"
$V /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
cp scripts/curbside-beach.mjs /tmp/cb.mjs
H=$(git rev-parse HEAD)
git fetch -q --depth=1 origin fd528305e050672bacda8cc65c03e369337d89b0 && git checkout -qf FETCH_HEAD && git log -1 --format=%h
$V /tmp/main > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
git checkout -qf $H; cp /tmp/cb.mjs scripts/curbside-beach.mjs
set +x
run() { echo "## $1 $2 $3"; timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/$1 --page=/index.html --map=$2 --cross=$3 ${4:+--from=$4} --speed=25 --list=6 2>&1 | cut -c1-260 | grep -v "KB at"; }
run head city sterling; run head city sterling; run head city lowkey; run head city lowkey; run head northridge lowkey; run head northpass northridge
