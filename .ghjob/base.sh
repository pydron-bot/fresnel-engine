git fetch -q --unshallow origin || true
for r in 78c88ac f59a41b; do
git worktree add -q /tmp/w-$r $r; ln -s $PWD/node_modules /tmp/w-$r/node_modules; cd /tmp/w-$r
npx vite build > /tmp/b.txt 2>&1 || tail -20 /tmp/b.txt
echo "@@ $r"
node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --tiers=high --backend=webgpu --scenarios=night --query=map=palmera
node scripts/bench.mjs --page=curbside-city --ci --budget=0 --quick --timeout=1500 --tiers=high --backend=webgpu --scenarios=night --query=map=city
cd - >/dev/null; done
