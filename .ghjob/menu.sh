mkdir -p /tmp/scratch /tmp/r; export BASE=5aeab92372cb6ee47062f3360a80397323a67ba7
build() { npx vite build > /tmp/r/build.out 2>&1 || { tail -30 /tmp/r/build.out; exit 1; }; echo "built $PWD $(du -sh dist-demo | cut -f1)"; }
main() { git fetch -q --depth 1 origin $BASE; git worktree add -q /tmp/main $BASE && ln -s $PWD/node_modules /tmp/main/node_modules && cp scripts/jprobe.mjs /tmp/main/scripts/ 2>/dev/null; true; }
build; timeout 900 node scripts/travel-probe.mjs --menu --route=lowkey,palmera,northpass,city --save --bar=0.25 --pieces=2 --timeout=600; echo "code $?"
timeout 900 node scripts/travel-probe.mjs --route=lowkey,palmera,sterling --save --midnight --stars=3 --pieces=2 --lose --timeout=600; echo "code $?"
timeout 600 node scripts/travel-probe.mjs --menu --picked=0.2@lowkey --route=city,sterling --pieces=2 --timeout=600; echo "code $?"
