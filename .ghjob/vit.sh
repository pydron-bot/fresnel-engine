npx vitest run --maxWorkers=4 2>&1 | grep -vE "✓|^ *$" | tail -60; exit ${PIPESTATUS[0]}
