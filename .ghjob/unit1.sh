npx vitest run --shard=1/3 2>&1 | grep -v '✓' | tail -60; exit ${PIPESTATUS[0]}
