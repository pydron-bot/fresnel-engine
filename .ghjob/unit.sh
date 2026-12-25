set -x
npm run -s typecheck && npx vitest run --maxWorkers=4 2>&1 | tail -60
exit ${PIPESTATUS[0]}
