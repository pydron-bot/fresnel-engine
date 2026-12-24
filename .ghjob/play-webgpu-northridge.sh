build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
git worktree add -f /tmp/old 9f8163b >/dev/null 2>&1; ln -s $PWD/node_modules /tmp/old/node_modules
build /tmp/old /tmp/dist-old; build $PWD $PWD/dist-demo
for i in 1 2 3; do for d in /tmp/dist-old $PWD/dist-demo; do
echo "== $d"; node scripts/bench.mjs --page=curbside-city --query=map=northridge --dist=$d --backend=webgpu --tiers=high --scenarios=idle,chase --quick --viewport=640x360 --out=/tmp/scratch/o >/dev/null 2>&1
node -e 'const fs=require("fs");const f=fs.readdirSync("/tmp/scratch/o").map(x=>"/tmp/scratch/o/"+x).sort().at(-1);const s=JSON.stringify(JSON.parse(fs.readFileSync(f)),(k,v)=>v);for(const m of s.matchAll(/"name":"(\w+)"|"fps":(\{[^}]*\})/g))console.log(m[1]??m[2]);fs.renameSync(f,f+".done")'
done; done
