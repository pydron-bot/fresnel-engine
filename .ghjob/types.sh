npx tsc --noEmit & a=$!
npx tsc -p tsconfig.examples.json & b=$!
npx tsc -p tools/editor & c=$!
r=0; for p in $a $b $c; do wait $p || r=1; done; exit $r
