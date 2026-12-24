npx vitest run --shard=3/3 2>&1 | grep -E '×|FAIL|Error|Tests |Test Files' | head -60; exit ${PIPESTATUS[0]}
