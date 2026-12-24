npx vitest run --maxWorkers=4 > /tmp/v.log 2>&1; c=$?; grep -v "✓" /tmp/v.log | tail -140; exit $c
