npx vitest run curbside Curbside sidewalk crowd Crowd storm sea city docs Docs guide api headlights cityMap 2>&1 | grep -v "✓" | tail -100; exit ${PIPESTATUS[0]}
