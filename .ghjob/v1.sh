npx vitest run --shard=1/4 2>&1 | tail -40; exit ${PIPESTATUS[0]}
