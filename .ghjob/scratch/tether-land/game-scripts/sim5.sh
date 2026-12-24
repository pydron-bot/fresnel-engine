cp /tmp/scratch/tether-land/game-scripts/probe5.test.ts tests/tethered/zzprobe5.test.ts
npx vitest run tests/tethered/zzprobe5.test.ts --disable-console-intercept 2>&1 | cut -c1-900 | tail -30
