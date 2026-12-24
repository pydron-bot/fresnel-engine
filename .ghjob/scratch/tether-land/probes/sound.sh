mkdir -p scripts/zz; cp /tmp/scratch/tether-land/probes/*.mjs scripts/zz/
MAIN=9f7e122c660322dc1898889a5e368638c53526b9
git fetch -q origin main; git worktree add -f /tmp/main $MAIN >/dev/null; ln -s $PWD/node_modules /tmp/main/node_modules
npx playwright install --with-deps firefox 2>&1 | tail -2
for r in $PWD /tmp/main; do for b in chromium firefox; do echo "--- $r $b"; node scripts/zz/sound.mjs --root=$r --browser=$b; done; done
