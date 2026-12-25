cp /tmp/scratch/rev-events/zzfuzz.test.ts tests/ && npx vitest run tests/zzfuzz.test.ts --reporter=basic 2>&1 | grep -vE '^\s*$|stdout' | tail -250
