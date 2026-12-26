npm run -s typecheck || exit 1; echo typecheck ok
npm run -s api >/dev/null && node scripts/codemod-7.0/build-map.mjs >/dev/null; git diff --exit-code --stat -- scripts || exit 1
echo nothing changed
npm run -s test:curbside:press -- --only hud --sizes owner,home,homeowner | tail -3; [ ${PIPESTATUS[0]} = 0 ] || exit 1
