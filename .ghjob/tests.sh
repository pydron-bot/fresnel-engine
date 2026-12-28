set -e
npm run typecheck
npx vitest run tests/splats.test.ts tests/docsSite.test.ts tests/docsSnippets.test.ts tests/docsEntryPoints.test.ts tests/codemod70.test.ts tests/dependencyRules.test.ts tests/engineReview.test.ts tests/hubChangelog.test.ts
npm run -s api && node scripts/codemod-7.0/build-map.mjs && npm run -s docs:sync
git diff --exit-code -- . ':!.github'
