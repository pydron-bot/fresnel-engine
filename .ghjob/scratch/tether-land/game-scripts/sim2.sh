cp /tmp/scratch/tether-land/game-scripts/probe2.test.ts tests/tethered/zzprobe2.test.ts
npx vitest run tests/tethered/zzprobe2.test.ts --disable-console-intercept 2>&1 | cut -c1-1500 | tail -200
