npm run build && npm run test:package; a=$?
echo "rapier in dist:"; grep -rl "dimforge" dist | head; grep -rl "from *['\"]@dimforge\|import(['\"]@dimforge" dist && a=9
ls -la dist/*.js | head -40; exit $a
