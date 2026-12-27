npm run typecheck || exit 1
npx vitest run tests/reactingGround.test.ts tests/curbsideGradeWiring.test.ts tests/wetGround.test.ts tests/curbsideDryRoads.test.ts tests/apiSurface.test.ts tests/supportMatrix.test.ts tests/docsSnippets.test.ts tests/lateLinks.test.ts tests/hubChangelog.test.ts || exit 2
npm run api && node scripts/codemod-7.0/build-map.mjs; git status --short | head
