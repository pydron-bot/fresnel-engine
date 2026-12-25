set -e
npm run typecheck
npx vitest run tests/studio*.test.ts tests/learning.test.ts tests/hudLayout.test.ts tests/apiSurface.test.ts tests/project*.test.ts tests/docs*.test.ts tests/codemod70.test.ts tests/kitSubpaths.test.ts 2>&1 | tail -30
exit ${PIPESTATUS[0]}
