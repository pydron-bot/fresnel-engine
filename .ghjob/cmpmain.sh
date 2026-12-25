set -x
cp scripts/curbside-beach.mjs /tmp/cb.mjs
git fetch --depth=1 origin a9fd928cbff8d2b61aa25c683448e65d42c91228 && git checkout -qf FETCH_HEAD && git log -1 --format=%h
cp /tmp/cb.mjs scripts/curbside-beach.mjs
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,back,inland --profile
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,back --profile
