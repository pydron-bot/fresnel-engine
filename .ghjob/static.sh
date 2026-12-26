npm run -s typecheck || exit 1; echo typecheck ok
npm run -s api >/dev/null && node scripts/codemod-7.0/build-map.mjs >/dev/null; git diff --exit-code --stat -- scripts || exit 1
echo nothing changed
npm run -s test:curbside:press -- --only hud --sizes owner,home | tail -3; exit ${PIPESTATUS[0]}
