set -e -o pipefail
npx tsc --noEmit && npx tsc -p tsconfig.examples.json && npx tsc -p tools/editor && npx vitest run tests/liquids.test.ts tests/docsSnippets.test.ts tests/apiSurface.test.ts tests/dependencyRules.test.ts tests/lateLinks.test.ts 2>&1 | tail -40
