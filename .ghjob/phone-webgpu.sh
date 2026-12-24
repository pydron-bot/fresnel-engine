set -e -o pipefail
build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
git worktree add -f /tmp/old 9f8163b >/dev/null 2>&1; ln -s $PWD/node_modules /tmp/old/node_modules
build /tmp/old /tmp/dist-old; build $PWD $PWD/dist-demo
echo "== before, approved"; node scripts/visual/run.mjs --only=curbside --skip=curbside-city-high,curbside-northridge-high --backend=webgpu --dist=/tmp/dist-old --approve=all
echo "== after"; node scripts/visual/run.mjs --only=curbside --skip=curbside-city-high,curbside-northridge-high --backend=webgpu
