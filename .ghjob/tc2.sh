 code=0; ( npm test -- --shard=3/3 2>&1 | grep -v "✓" | tail -40; exit ${PIPESTATUS[0]} ) || { echo "tests 3 FAILED"; code=1; }
npm run -s typecheck || { echo "typecheck FAILED"; code=1; }
npm run -s api > /dev/null; git diff --exit-code --stat scripts/api || { echo "api FAILED"; code=1; }
echo "code $code"; exit $code
