set -e
npx vitest run tests/ropes.test.ts tests/docsSite.test.ts tests/docsSnippets.test.ts tests/docsEntryPoints.test.ts tests/learning.test.ts tests/apiSurface.test.ts tests/publicApiStable.test.ts
npm run -s typecheck
