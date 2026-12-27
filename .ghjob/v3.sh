npx vitest run --shard=3/4 2>&1 | tail -40; exit ${PIPESTATUS[0]}
