npx vitest run --shard=2/4 2>&1 | tail -40; exit ${PIPESTATUS[0]}
