# The fault put back: give everything back at once, and nothing after compiling.
sed -i 's/      if (!warming) free();/      free();/; s/        if (!--warming \&\& disposed) free();/        warming--;/' src/experimental/trees/grove.ts && git diff src
node scripts/tree-forest-smoke.mjs
