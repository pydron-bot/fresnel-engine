npm run typecheck; a=$?
npx vitest run tests/studio*.test.ts tests/savedFormats.test.ts tests/project*.test.ts tests/apiSurface.test.ts 2>&1 | tail -40; exit $a
