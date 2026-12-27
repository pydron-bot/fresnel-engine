export HOW=props; cp /tmp/scratch/planted/with/swap.ts swap-maps.ts && ls -l swap-maps.ts && npx vite-node swap-maps.ts || exit 9
npx vitest run > /tmp/scratch/full.out 2>&1; c=$?
grep -aE "^ FAIL |Tests  |Test Files  |^(AssertionError|Error|TypeError)" /tmp/scratch/full.out | cut -c1-260 | sort | uniq -c | sort -rn | head -140 > /tmp/scratch/fails.txt
echo vitest $c
node examples/replay/extract-regions.mjs; echo "replay board: $(git diff --stat -- examples/replay/regions.json | tail -1)"
exit $c
