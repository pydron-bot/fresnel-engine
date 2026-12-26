npx vitest run --shard=2/3 2>&1 | grep -v '✓' | tail -80; exit ${PIPESTATUS[0]}
