set -e
npm run build 2>&1 | tail -1
npm run test:learning 2>&1 | tail -30
exit ${PIPESTATUS[0]}
