V="npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir"
H=$(git rev-parse HEAD); D=/tmp/scratch/steady/review
$V /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
for v in "main 9a26bbe4f5dd44f3b2e3da8a9db624e9c65b2a41" "beach b90dbfefde45850d435974e148672dff7bfcf929"; do set -- $v
  git fetch -q --depth=1 origin $2 && git checkout -qf FETCH_HEAD && git log -1 --format=%h
  $V /tmp/$1 > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
done
git checkout -qf $H; cp $D/probe.mjs scripts/curbside-beach.mjs
town() { v=$1; shift; echo "## $v town $*"; timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/$v --page=/index.html --map=sterling --town --profile --label=$v --list=8 --top=8 "$@" 2>&1 | grep -v "^ *[0-9.]* / " | cut -c1-300; }
cross() { v=$1; shift; echo "## $v cross $*"; timeout 420 node scripts/curbside-beach.mjs --dir=/tmp/$v --page=/index.html --profile --list=10 --top=10 "$@" 2>&1 | grep -v "^ *[0-9.]* / " | grep "CROSSING\|PARTS\|over 33:\|pageerror\| s: \|ms (\|compiled\|^         " | cut -c1-260; }
for r in "city sterling" "sterling city"; do set -- $r; for v in main beach head beach head; do cross $v --map=$1 --cross=$2; done; done; exit 0
