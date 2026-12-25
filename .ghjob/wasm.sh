set -e
npm run build:site > /tmp/scratch/build.log 2>&1 || { tail -40 /tmp/scratch/build.log; exit 1; }
M=$(grep -rl "AGFzbQ" dist-demo | xargs grep -lE "createRigidBody|numSolverIterations" || true); echo "with Rapier's WebAssembly:"; for f in $M; do ls -la $f; echo "gz $(gzip -c $f | wc -c)"; done
[ "$(echo "$M" | wc -w)" = 1 ] || { echo "expected exactly one chunk"; exit 1; }
b=$(basename $M); echo "named by:"; grep -rl "$b" dist-demo
