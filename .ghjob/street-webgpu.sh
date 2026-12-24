build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
git worktree add -f /tmp/old 26609ef >/dev/null 2>&1; ln -s $PWD/node_modules /tmp/old/node_modules
build /tmp/old /tmp/dist-old; build $PWD $PWD/dist-demo
V="node scripts/visual/run.mjs --only=curbside-city,curbside-lowkey,curbside-northridge,curbside-testlake,curbside-sterling --skip=curbside-city-high,curbside-northridge-high --backend=webgpu"
for i in 1 2 3; do echo "== before $i"; $V --dist=/tmp/dist-old; done
echo "== before, approved"; $V --dist=/tmp/dist-old --approve=all
for i in 1 2; do echo "== after $i"; $V; done
