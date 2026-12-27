npm run -s typecheck; echo "typecheck $?"
npx vitest run 2>&1 | grep -vE "✓|↓" | tail -80; echo "vitest ${PIPESTATUS[0]}"
