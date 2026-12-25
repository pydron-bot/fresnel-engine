npm run -s build:site > /tmp/b.log 2>&1 || (tail -20 /tmp/b.log; exit 1); npm run -s test:visual -- --only=curbside-city,curbside-northridge 2>&1 | tail -40; exit ${PIPESTATUS[0]}
