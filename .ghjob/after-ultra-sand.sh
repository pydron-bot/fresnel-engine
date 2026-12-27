node scripts/liquids-float-check.mjs --tiers=ultra --mats=sand; a=$?; node scripts/liquids-float-check.mjs --tiers=ultra --mats=sand --late=3 && exit $a
