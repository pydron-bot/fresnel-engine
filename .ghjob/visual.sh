npm run build:site 2>&1 | tail -3
npm run test:visual -- --only=curbside 2>&1 | tail -80
exit ${PIPESTATUS[0]}
