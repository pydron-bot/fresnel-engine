mkdir -p /tmp/scratch /tmp/r; export BASE=5aeab92372cb6ee47062f3360a80397323a67ba7
build() { npx vite build > /tmp/r/build.out 2>&1 || { tail -30 /tmp/r/build.out; exit 1; }; echo "built $PWD $(du -sh dist-demo | cut -f1)"; }
main() { git fetch -q --depth 1 origin $BASE; git worktree add -q /tmp/main $BASE && ln -s $PWD/node_modules /tmp/main/node_modules && cp scripts/jprobe.mjs /tmp/main/scripts/ 2>/dev/null; true; }
build; timeout 1700 node scripts/travel-probe.mjs --route=lowkey,palmera --turnback=0.03,0.08,0.13,0.18,0.23,0.28,0.33,0.38,0.5,0.8 --pieces=3 --timeout=600; echo "code $?"
timeout 1200 node scripts/travel-probe.mjs --route=northridge,northpass --turnback=0.05,0.15,0.25,0.35,0.6 --pieces=3 --timeout=600; echo "code $?"
