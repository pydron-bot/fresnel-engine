build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
git worktree add -f /tmp/old 739e445 >/dev/null 2>&1; ln -s $PWD/node_modules /tmp/old/node_modules
build /tmp/old /tmp/dist-old; build $PWD $PWD/dist-demo
V="node scripts/visual/run.mjs --only=curbside-northridge-high --backend=webgpu"; r=0
echo "== before, approved"; $V --dist=/tmp/dist-old --approve=all
echo "== before again"; $V --dist=/tmp/dist-old || r=1
echo "== after"; $V || r=1
echo "== after again"; $V || r=1
exit $r
