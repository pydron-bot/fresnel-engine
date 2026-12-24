mkdir -p scripts/zz; cp /tmp/scratch/tether-land/probes/*.mjs scripts/zz/
MAIN=9f7e122c660322dc1898889a5e368638c53526b9
[ ! -f examples/tethered/index.html ] || npm run build:tether 2>&1 | tail -3
main() { git fetch -q origin main; git worktree add -f /tmp/main $MAIN >/dev/null; ln -s $PWD/node_modules /tmp/main/node_modules; (cd /tmp/main && npm run build:tether 2>&1 | tail -3); }

main
echo "--- branch webgl phone same map"; node scripts/zz/leaks.mjs --n=8 --repair
echo "--- main webgl phone same map"; node scripts/zz/leaks.mjs --n=8 --dist=/tmp/main/dist-tether
