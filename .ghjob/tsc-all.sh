npx tsc --noEmit & a=$!; npx tsc -p tsconfig.examples.json & b=$!; npx tsc -p tools/editor & c=$!
wait $a; x=$?; wait $b; y=$?; wait $c; z=$?; echo "core $x examples $y editor $z"; exit $((x+y+z))
