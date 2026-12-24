build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
git worktree add -f /tmp/old 3e05371 >/dev/null 2>&1; ln -s $PWD/node_modules /tmp/old/node_modules
build /tmp/old /tmp/dist-old
V="node scripts/visual/run.mjs --only=curbside-lowkey,curbside-testlake,curbside-sterling --backend=webgpu"
for i in 1 2; do echo "== travel $i"; $V --dist=/tmp/dist-old; done
