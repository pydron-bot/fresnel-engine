npm run build > /tmp/b.log 2>&1 || (tail -20 /tmp/b.log; exit 1); npm run test:external -- --out=external-shots 2>&1 | tail -40; exit ${PIPESTATUS[0]}
