mkdir -p examples/curbside-city/screenshots
t(){ local a=$(date +%s); "$@" > /tmp/prep.out 2>&1; local r=$?; echo "$1 $2 $3: exit $r, $(( $(date +%s)-a )) s"; [ $r = 0 ] || tail -40 /tmp/prep.out; }
t npm run build:site; t npm run build; t npm run build:storm-rescue; tail -1 /tmp/prep.out
du -sh dist-demo dist-demo/curbside dist-demo/tether dist-demo/storm-rescue; mkdir -p /tmp/scratch/pwa
send(){ for f in "$1"/*.jpg; do n=$(basename $f .jpg); base64 -w 990 "$f" | split -l 148 -d - /tmp/scratch/pwa/"$2"__"$n"__ --additional-suffix=.txt; done; }
