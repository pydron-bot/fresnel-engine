code=0; ( npm test -- --shard=3/3 2>&1 | grep -v "✓" | tail -40; exit ${PIPESTATUS[0]} ) || { echo "tests 3 FAILED"; code=1; }
npm run -s typecheck || { echo "typecheck FAILED"; code=1; }
npm run -s api > /dev/null; git diff --exit-code --stat scripts/api || { echo "api FAILED"; code=1; }
node scripts/curbside-touch.mjs 2>&1 | tail -30; [ ${PIPESTATUS[0]} = 0 ] || { echo "touch FAILED"; code=1; }
npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
timeout 900 node scripts/travel-probe.mjs --dir=/tmp/head --page=/index.html --own --route=city,sterling,city 2>&1 | cut -c1-260 | grep -v "^ *|" | tail -40; [ ${PIPESTATUS[0]} = 0 ] || { echo "crossing FAILED"; code=1; }
echo "code $code"; exit $code
