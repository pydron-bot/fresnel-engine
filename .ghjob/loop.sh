TAKE=1
V="npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir"
H=$(git rev-parse HEAD); cp scripts/curbside-beach.mjs /tmp/cb.mjs
$V /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
if [ -n "$TAKE" ]; then
  sed -i 's/(!begun || ahead.sure)/(!begun || ahead.sure || this.sure >= 3)/' examples/curbside-city/crossingRuntime.ts; git diff --stat
  $V /tmp/take3 > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
  git checkout -q examples/curbside-city/crossingRuntime.ts
fi
for v in "main 9a26bbe4f5dd44f3b2e3da8a9db624e9c65b2a41" "beach b90dbfefde45850d435974e148672dff7bfcf929"; do set -- $v
  git fetch -q --depth=1 origin $2 && git checkout -qf FETCH_HEAD && git log -1 --format=%h
  $V /tmp/$1 > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
done
git checkout -qf $H; cp /tmp/cb.mjs scripts/curbside-beach.mjs
run() { v=$1; shift; timeout 560 node scripts/curbside-beach.mjs --dir=/tmp/$v --page=/index.html --profile --label=$v "$@" > /tmp/o.log 2>&1; c=$?; echo "## $v $* (exit $c)"; grep "TABLE\|FAILED\|CROSSING\|before the cut:\|past the cut:\|pageerror\| → \|worked on\|over 33 ms while" /tmp/o.log | cut -c1-1500; grep -q "over 33:" /tmp/o.log || tail -30 /tmp/o.log | cut -c1-600; }
all() { for v in main beach head; do run $v --town "$@"; done; }
for v in beach head take3 beach head take3; do run $v --map=sterling "--after=-300,-95;300,-95;0,-95;0,-200;0,-95;300,-95;0,-95;0,-200;0,-95;300,-95;0,-95" --cross=city; done; exit 0
