npx vitest run tests/instanceTwins.test.ts tests/mapSwitchReuse.test.ts tests/worldSlot.test.ts --maxWorkers=2 2>&1 | tail -60; npx tsc --noEmit | head
