npm run -s typecheck > /tmp/scratch/type.txt 2>&1; a=$?; npm test > /tmp/scratch/unit.txt 2>&1; b=$?; grep -E "Test Files|Tests |FAIL" /tmp/scratch/unit.txt
echo "typecheck $a unit $b"; exit $((a+b))
