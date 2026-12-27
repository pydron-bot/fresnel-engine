export NO_COLOR=1 FORCE_COLOR=0; npm run test:docs 2>&1 | tail -40; exit ${PIPESTATUS[0]}
