npm run -s typecheck && echo TYPES OK
npm run -s api > /tmp/api.log 2>&1; tail -3 /tmp/api.log; node scripts/codemod-7.0/build-map.mjs | tail -3; git status --short | head; git diff | head -60
npx vitest run --maxWorkers=4 2>&1 | grep -v "✓" | tail -60
exit ${PIPESTATUS[0]}
