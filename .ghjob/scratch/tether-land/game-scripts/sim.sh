cp /tmp/scratch/tether-land/game-scripts/probe.test.ts tests/tethered/zzprobe.test.ts
npx vitest run tests/tethered/zzprobe.test.ts --disable-console-intercept 2>&1 | cut -c1-2500 | tail -300
