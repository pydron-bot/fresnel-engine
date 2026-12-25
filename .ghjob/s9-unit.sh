set -o pipefail; code=0
for i in 1 2 3; do npx vitest run --shard=$i/3 > /tmp/v.txt 2>&1 && echo "PASS vitest $i" || { code=1; echo "FAIL vitest $i"; }; grep -v "✓" /tmp/v.txt | tail -25; done; exit $code
