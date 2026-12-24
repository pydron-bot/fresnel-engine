node scripts/codemod-7.0/build-map.mjs; npm run api; git diff --stat; git diff scripts > /tmp/scratch/exports-diff.txt
npx vitest run tests/curbside*.test.ts tests/*raffic*.test.ts tests/aiAudioRegressions.test.ts tests/codemod70.test.ts tests/apiSurface.test.ts tests/kitSubpaths.test.ts tests/eventDirector.test.ts
