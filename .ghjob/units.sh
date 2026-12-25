npm test 2>&1 | grep -v "✓" | tail -80; exit ${PIPESTATUS[0]}
