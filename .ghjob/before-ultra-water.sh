mkdir -p old && git archive 73aba16a src/experimental/liquids | tar x -C old || exit 9
node scripts/liquids-float-check.mjs --src=old/src/experimental/liquids --tiers=ultra --mats=water
