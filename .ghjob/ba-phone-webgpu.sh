git worktree add -q /tmp/base 714d497 && ln -s $PWD/node_modules /tmp/base/node_modules
(cd /tmp/base && npx vite build > /tmp/base.log 2>&1) & npx vite build > /tmp/new.log 2>&1 & wait
ls dist-demo/curbside-city/index.html /tmp/base/dist-demo/curbside-city/index.html || { tail -20 /tmp/base.log /tmp/new.log; exit 1; }
probe() { node scripts/travel-probe.mjs --size=320x180 --timeout=1200 --tier=phone --backend=webgpu --own --share=0.05 "$@" 2>&1 | grep -v '^ *|' | cut -c1-900; return ${PIPESTATUS[0]}; }
echo "== after"; probe --pieces=25; new=$?
echo "== before (714d497)"; probe --dir=/tmp/base/dist-demo --pieces=0; old=$?
echo "exit codes: before $old (must fail), after $new"; [ $new = 0 ] && [ $old != 0 ]
