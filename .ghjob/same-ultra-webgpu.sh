npx vite build -c vite.curbside.config.ts --outDir $PWD/dist-demo/curbside-city --emptyOutDir 2>&1 | tail -1; echo "<html></html>" > dist-demo/index.html
git worktree add -f /tmp/old 09f4eb2be96d57ee5eaebcc4354027601597851c >/dev/null 2>&1; cp src/vfx/weather.ts /tmp/old/src/vfx/weather.ts; ln -s $PWD/node_modules /tmp/old/node_modules; (cd /tmp/old && npx vite build -c vite.curbside.config.ts --outDir /tmp/dist-old/curbside-city --emptyOutDir 2>&1 | tail -1); echo "<html></html>" > /tmp/dist-old/index.html
sed -i 's/tier=high/tier=ultra/' scripts/visual/scenes.mjs
V="node scripts/visual/run.mjs --only=curbside-city-high,curbside-northridge-high --backend=webgpu"; r=0
echo "== before"; $V --dist=/tmp/dist-old --approve=all | grep -v "^new"
echo "== after"; $V || r=1
exit $r
