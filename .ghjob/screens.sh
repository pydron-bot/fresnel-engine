npm run -s build:site > /tmp/b.log 2>&1 || (tail -20 /tmp/b.log; exit 1); npm run test:curbside:screens 2>&1 | tail -12; exit ${PIPESTATUS[0]}
