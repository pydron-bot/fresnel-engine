npm test -- --shard=2/3 2>&1 | grep -v '✓' | tail -60; exit ${PIPESTATUS[0]}
