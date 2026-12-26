code=0; V="npx vite build --config vite.curbside.config.ts --minify false --emptyOutDir --outDir"
$V /tmp/head > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
H=$(git rev-parse HEAD); cp scripts/curbside-beach.mjs /tmp/cb.mjs
git fetch -q --depth=1 origin 9a26bbe4f5dd44f3b2e3da8a9db624e9c65b2a41 && git checkout -qf FETCH_HEAD && $V /tmp/main > /tmp/build.log 2>&1 || tail -20 /tmp/build.log
git checkout -qf $H; cmp /tmp/cb.mjs scripts/curbside-beach.mjs
go() { v=$1; shift; "$@" > /tmp/o.log 2>&1; c=$?; echo "## $v: exit $c"; grep "TABLE\|FAILED\|CROSSING\|cut:\|→" /tmp/o.log | cut -c1-3000; }
for n in 1 2 3; do go "leave, this branch" npm run test:curbside:leave -- --dir=/tmp/head --page=/index.html; [ $c = 0 ] || code=1; done
go "leave, 0.102.2 (has to fail)" npm run test:curbside:leave -- --dir=/tmp/main --page=/index.html; [ $c = 1 ] || code=1
go "straight out" node scripts/curbside-beach.mjs --dir=/tmp/head --page=/index.html --map=sterling --cross=city --profile --budget; [ $c = 0 ] || code=1
go "in town" npm run test:curbside:town -- --dir=/tmp/head --page=/index.html; [ $c = 0 ] || code=1
exit $code
