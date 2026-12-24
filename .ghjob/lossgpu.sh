mkdir -p scripts/zz; cp /tmp/scratch/tether-land/probes/*.mjs scripts/zz/
MAIN=9f7e122c660322dc1898889a5e368638c53526b9
[ ! -f examples/tethered/index.html ] || npm run build:tether 2>&1 | tail -3
main() { git fetch -q origin main; git worktree add -f /tmp/main $MAIN >/dev/null; ln -s $PWD/node_modules /tmp/main/node_modules; (cd /tmp/main && npm run build:tether 2>&1 | tail -3); }

main
echo "--- branch webgpu"; node scripts/zz/loss.mjs --backend=webgpu; echo "--- main webgpu"; node scripts/zz/loss.mjs --backend=webgpu --dist=/tmp/main/dist-tether
