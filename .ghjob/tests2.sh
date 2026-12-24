npm run api >/dev/null; git diff -U0 scripts/api > /tmp/scratch/api-patch.txt; wc -l /tmp/scratch/api-patch.txt
npx vitest run tests/curbside*.test.ts tests/*raffic*.test.ts tests/aiAudioRegressions.test.ts tests/codemod70.test.ts tests/apiSurface.test.ts tests/kitSubpaths.test.ts tests/eventDirector.test.ts tests/*itizen*.test.ts tests/*ocs*.test.ts 2>&1 | grep -v "✓" | tail -100
exit ${PIPESTATUS[0]}
