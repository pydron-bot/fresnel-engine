npx tsc --noEmit & a=$!; npx tsc -p tsconfig.examples.json --noEmit & b=$!; npx tsc -p tools/editor --noEmit & c=$!
wait $a; x=$?; wait $b; y=$?; wait $c; z=$?; echo types $x $y $z; [ $((x+y+z)) = 0 ]
npx vitest run --maxWorkers=3 tests/regional tests/curbsideInterface tests/curbsideMusic tests/frontDoor tests/worldLift tests/curbsidePlaces tests/trafficJams.northpass tests/apiSurface
