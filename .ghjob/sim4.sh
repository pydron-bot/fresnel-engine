cp /tmp/scratch/tether-land/game-scripts/probe4.test.ts tests/tethered/zzprobe4.test.ts
npx vitest run tests/tethered/zzprobe4.test.ts --disable-console-intercept 2>&1 | cut -c1-900 | tail -30
