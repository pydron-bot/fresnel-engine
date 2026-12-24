set -e -o pipefail
build() { (cd $1 && npx vite build -c vite.curbside.config.ts --outDir $2/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > $2/index.html; }
git worktree add -f /tmp/old 9f8163b >/dev/null 2>&1; ln -s $PWD/node_modules /tmp/old/node_modules
build /tmp/old /tmp/dist-old; build $PWD $PWD/dist-demo
for i in 1 2 3; do for d in /tmp/dist-old $PWD/dist-demo; do
echo "== $d"; node scripts/load-probe.mjs --dist=$d --backend=webgpu --tier=high --query=map=northridge | grep -E "^web|error|DIFFER|prewarm" ; done; done
