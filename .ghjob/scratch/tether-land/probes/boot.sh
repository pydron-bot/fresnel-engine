mkdir -p scripts/zz; cp /tmp/scratch/tether-land/probes/*.mjs scripts/zz/
MAIN=9f7e122c660322dc1898889a5e368638c53526b9
[ ! -f examples/tethered/index.html ] || npm run build:tether 2>&1 | tail -3
main() { git fetch -q origin main; git worktree add -f /tmp/main $MAIN >/dev/null; ln -s $PWD/node_modules /tmp/main/node_modules; (cd /tmp/main && npm run build:tether 2>&1 | tail -3); }

main
echo "--- branch, one frame GLB never answers"; node scripts/zz/stall.mjs --hold='\.glb$' --secs=150
echo "--- branch, control"; node scripts/zz/stall.mjs
echo "--- main, one GLB never answers"; node scripts/zz/stall.mjs --dist=/tmp/main/dist-tether --hold='\.glb$' --secs=150
echo "--- frontier mouse"; node scripts/zz/frontier.mjs
echo "--- frontier touch"; node scripts/zz/frontier.mjs --touch
