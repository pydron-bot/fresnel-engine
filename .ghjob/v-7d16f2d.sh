set -o pipefail
git fetch -q --depth=1 origin 7d16f2d9edaa22105ae00c29cff8013c279c7c4b || exit 1; git checkout -q FETCH_HEAD -- src examples || exit 1
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
npm run test:visual -- --backend=webgl --only=curbside-city-high 2>&1 | grep "FAIL\|ok \|failed\|passed\|rror"
