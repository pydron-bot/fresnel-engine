npm run typecheck; a=$?
npm run api; b=$?; git diff --stat -- scripts/api
npx vitest run 2>&1 | grep -E "×|→|Tests |FAIL|Files |Error:" | cut -c1-300 | head -80; c=${PIPESTATUS[0]}
echo "types $a api $b tests $c"; exit $((a+b+c))
