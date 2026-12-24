npm run api; node scripts/codemod-7.0/build-map.mjs
npx tsc --noEmit & a=$!; npx tsc -p tsconfig.examples.json & b=$!; npx tsc -p tools/editor & c=$!
r=0; wait $a || r=1; wait $b || r=1; wait $c || r=1; echo "types $r"
npx vitest run tests/apiSurface.test.ts tests/codemod70.test.ts 2>&1 | tail -15 || r=1
echo "@@@diff"; git diff scripts; echo "@@@enddiff"; exit $r
