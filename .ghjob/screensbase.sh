git fetch -q --depth=1 origin 4d4d21077312c91db8f6336036f00e905732e293 && git checkout -qf 4d4d21077312c91db8f6336036f00e905732e293 || exit 1; npm ci > /tmp/ci.log 2>&1
npm run -s build:site > /tmp/b.log 2>&1 || (tail -20 /tmp/b.log; exit 1); npm run test:curbside:screens 2>&1 | tail -12; exit ${PIPESTATUS[0]}
