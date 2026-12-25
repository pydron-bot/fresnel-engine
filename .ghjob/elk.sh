npx vitest run tests/curbsideEventsPlay.test.ts tests/trafficJams.*.test.ts tests/supportMatrix.test.ts 2>&1 | grep -E "×|→|Tests|elk"; exit ${PIPESTATUS[0]}
