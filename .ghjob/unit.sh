set -x
r=0
npm run typecheck || r=1
npx vitest run tests/curbside tests/map tests/bay tests/world tests/docs tests/studio tests/regional || r=1
exit $r
