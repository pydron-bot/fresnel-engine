mkdir -p /tmp/scratch /tmp/r; export BASE=5aeab92372cb6ee47062f3360a80397323a67ba7
build() { npx vite build > /tmp/r/build.out 2>&1 || { tail -30 /tmp/r/build.out; exit 1; }; echo "built $PWD $(du -sh dist-demo | cut -f1)"; }
main() { git fetch -q --depth 1 origin $BASE; git worktree add -q /tmp/main $BASE && ln -s $PWD/node_modules /tmp/main/node_modules && cp scripts/jprobe.mjs /tmp/main/scripts/ 2>/dev/null; true; }
build; main; (cd /tmp/main && build); for i in 1 2; do for d in /tmp/main $PWD; do echo "##### $d run $i"
for r in sterling,palmera palmera,lowkey northpass,northridge; do timeout 500 node $d/scripts/travel-probe.mjs --dir=$d/dist-demo --route=$r --own --share=0.05 --pieces=14 2>&1 | grep -vE "the picture|^\[console"; done; done; done
