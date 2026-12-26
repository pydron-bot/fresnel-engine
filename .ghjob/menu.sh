npx vite build > /tmp/build.out 2>&1 || exit 1
timeout 3000 node scripts/travel-probe.mjs --route=city,sterling,palmera --menu --picked=0.5 --backend=webgpu > /tmp/t.out 2>&1; c=$?
grep '^\[\|problem\|Every\|there after\|rror' /tmp/t.out | cut -c1-600; exit $c
