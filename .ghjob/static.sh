set -x
npm run typecheck; a=$?
npm run api; b=$?
git diff --stat -- scripts/api; cp scripts/api/api.json /tmp/scratch/api-new.bin; git diff -- scripts/api > /tmp/scratch/api.txt; wc /tmp/scratch/api.txt
npx vitest run tests/curbside*.test.ts tests/lostBetweenWorlds.test.ts tests/lightingGuard.test.ts tests/environmentBake.test.ts tests/foliageField.test.ts tests/rampsAndStunts1to1.test.ts tests/uiKit1to1.test.ts 2>&1 | grep -vE '^ +✓' | tail -60; c=${PIPESTATUS[0]}
echo "types $a api $b tests $c"; exit $((a+b+c))
