npx vitest run --shard=1/2 2>&1 | tail -60; exit ${PIPESTATUS[0]}
