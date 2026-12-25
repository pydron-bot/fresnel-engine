npx tsc --noEmit & a=$!; npx tsc -p tsconfig.examples.json & b=$!; npx tsc -p tools/editor & c=$!
r=0; wait $a || r=1; wait $b || r=1; wait $c || r=1; echo "types $r"; exit $r
