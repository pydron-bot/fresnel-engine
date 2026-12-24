npx tsc --noEmit & a=$!; npx tsc -p tools/editor --noEmit & b=$!; npx tsc -p tsconfig.examples.json & d=$!
wait $a; echo "tsc $?"; wait $b; echo "tsc editor $?"; wait $d; echo "tsc examples $?"
npx vitest run --maxWorkers=4 > /tmp/v.txt 2>&1; c=$?; grep -E "FAIL|Tests|Test Files" /tmp/v.txt | tail -20; exit $c
