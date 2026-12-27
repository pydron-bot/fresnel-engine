git fetch -q --depth 1 origin 8f0dc084 2>/dev/null || git fetch -q origin wip/next-land
git checkout -q --force $(git rev-parse FETCH_HEAD) || exit 1
git log --oneline -1
set -e
npx vite build --config vite.curbside.config.ts --minify false --outDir "$PWD/dist-counts" > /tmp/scratch/build.txt 2>&1 || { tail -30 /tmp/scratch/build.txt; exit 1; }
npx vite preview --config vite.curbside.config.ts --outDir "$PWD/dist-counts" --port 4199 --strictPort > /tmp/scratch/preview.txt 2>&1 &
sleep 6; curl -sI http://localhost:4199/index.html | head -1
node /tmp/scratch/rev6-clouds/probe2.mjs http://localhost:4199/index.html travel
kill %1
