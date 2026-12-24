git apply /tmp/scratch/ghjob-jobs/title/fix.patch || exit 6
npx tsc --noEmit -p tsconfig.examples.json && npx vitest run tests/curbsideGpuRecovery.test.ts tests/curbsideEdge.test.ts 2>&1 | tail -12; exit ${PIPESTATUS[0]}
