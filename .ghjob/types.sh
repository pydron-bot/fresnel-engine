export NO_COLOR=1 FORCE_COLOR=0; npm run typecheck 2>&1 | tail -6; exit ${PIPESTATUS[0]}
