c=0
t() { local s=$SECONDS; npm run "$@" > /tmp/scratch/$(echo $1 | tr : _).out 2>&1; local r=$?; tail -n 12 /tmp/scratch/$(echo $1 | tr : _).out; if [ $r = 0 ]; then echo "@@ $* passed in $((SECONDS-s)) s"; else echo "@@ $* FAILED ($r) in $((SECONDS-s)) s"; tail -n 60 /tmp/scratch/$(echo $1 | tr : _).out; c=1; fi; }
t build:site
t build
t build:storm-rescue
ls -l dist-demo/features/tree-designer dist-demo/studio/trees.html
du -sb dist-demo/assets | cut -f1
t test:showcase
t test:studio:home
t "test:studio-music" -- --showcase
t test:curbside:studio
s=$SECONDS; for b in webgl webgpu; do node scripts/smoke.mjs --backend=$b --only=feature-tree-designer --seconds=6 --viewport=640x360 || c=1; done; echo "@@ smoke of the orchard page $((SECONDS-s)) s"
node scripts/smoke.mjs --backend=webgpu --only=features-catalog --seconds=6 || c=1
node scripts/studio-trees-smoke.mjs --preview && echo "@@ trees on the built Studio passed" || { c=1; echo "@@ trees on the built Studio FAILED"; }
node scripts/studio-guards-smoke.mjs --preview && echo "@@ guards on the built Studio passed" || { c=1; echo "@@ guards on the built Studio FAILED"; }
node scripts/studio-forest-mission-smoke.mjs && echo '@@ forest mission passed' || { c=1; echo '@@ forest mission FAILED'; }
exit $c
