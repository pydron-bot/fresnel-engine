npx vitest run --shard=1/3 2>&1 | grep -v '✓' | tail -80; exit ${PIPESTATUS[0]}
