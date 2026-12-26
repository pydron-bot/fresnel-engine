# The fault put back: give everything back at once, also while warm runs.
sed -i 's/      if (!warming) free();/      free();/' src/experimental/trees/grove.ts && git diff --stat
node scripts/tree-forest-smoke.mjs
