npm run build >/dev/null 2>&1; npm run test:external 2>&1 | tail -40; exit ${PIPESTATUS[0]}
