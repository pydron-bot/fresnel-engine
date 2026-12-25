set -x
npx vite build --config vite.curbside.config.ts --minify false --outDir /tmp/dist --emptyOutDir > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,back,inland --profile --budget
node scripts/curbside-beach.mjs --dir=/tmp/dist --page=/index.html --routes=beach,back --profile --budget
