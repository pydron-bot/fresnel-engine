cp /tmp/scratch/tether-land/game-scripts/probe6.test.ts tests/tethered/zzprobe6.test.ts
npx vitest run tests/tethered/zzprobe6.test.ts --disable-console-intercept 2>&1 | cut -c1-1500 | tail -60
