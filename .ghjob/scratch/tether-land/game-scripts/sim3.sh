cp /tmp/scratch/tether-land/game-scripts/probe3.test.ts tests/tethered/zzprobe3.test.ts
npx vitest run tests/tethered/zzprobe3.test.ts --disable-console-intercept 2>&1 | cut -c1-900 | tail -30
