set -x
P=$PWD
git fetch -q origin main && git worktree add -q /tmp/main origin/main && ln -s $P/node_modules /tmp/main/node_modules
(cd /tmp/main && npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log)
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,inland --profile
