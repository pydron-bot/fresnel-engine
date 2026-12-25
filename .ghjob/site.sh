set -e
npm run build:site > /tmp/scratch/site-build.log 2>&1 || { tail -40 /tmp/scratch/site-build.log; exit 1; }
echo "--- files with Rapier's wasm or name"; grep -rlE "rapier3d|RawRigidBodySet|dimforge" dist-demo | xargs ls -la
echo "--- pages that preload or name that chunk"; for f in $(grep -rlE "RawRigidBodySet" dist-demo --include=*.js); do b=$(basename $f); echo "chunk $b $(gzip -c $f | wc -c) gz"; grep -rl "$b" dist-demo | head; done
echo "--- games with the built-in solver or the navigation mesh in them"; grep -rlE "This physics world was disposed|Not a navigation tile this version" dist-demo --include=*.js
echo "--- offline lists naming it"; grep -rlE "rapier" dist-demo --include=*.json --include=sw*.js --include=*.webmanifest || true
du -sb dist-demo/curbside dist-demo/tether; git stash list | head -1
