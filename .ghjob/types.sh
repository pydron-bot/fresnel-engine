npx tsc --noEmit & A=$!; npx tsc -p tsconfig.examples.json --noEmit & B=$!; npx tsc -p tools/editor --noEmit & C=$!
R=0; wait $A || R=1; wait $B || R=1; wait $C || R=1; exit $R
