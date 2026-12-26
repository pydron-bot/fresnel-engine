code=0
for s in 1 2; do npm test -- --shard=$s/3 2>&1 | grep -v '✓' | tail -60; [ ${PIPESTATUS[0]} = 0 ] || code=1; done
exit $code
