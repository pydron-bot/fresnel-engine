npx vitest run tests/curbside* tests/worldLight* tests/water* tests/phase6* 2>&1 | tail -40; exit ${PIPESTATUS[0]}
