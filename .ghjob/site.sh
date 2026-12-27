set -e
npx tsc --noEmit -p . && echo types ok
npx vitest run tests/flocks.test.ts tests/apiSurface.test.ts tests/docsSnippets.test.ts tests/supportMatrix.test.ts tests/learning.test.ts tests/lateLinks.test.ts tests/hubChangelog.test.ts 2>&1 | tail -12
npm run api >/dev/null 2>&1 || true; git diff --stat -- scripts/api docs examples | tail -3
grep -n '"smoke\|"build' package.json
