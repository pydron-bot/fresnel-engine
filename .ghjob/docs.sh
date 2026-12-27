set -e
npm run build:docs 2>&1 | tail -3
node scripts/docs/smoke.mjs
npx vitest run tests/docsSite.test.ts tests/docsSnippets.test.ts 2>&1 | tail -8
