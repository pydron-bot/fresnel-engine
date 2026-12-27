npx vite build 2>&1 | tail -3; ls dist-demo/features/planet
node scripts/smoke.mjs --only=feature-planet; a=$?
echo "== the same check on the old build: it has to fail"
git checkout -q HEAD~3 -- src || { git fetch -q --deepen=5; git checkout -q 0004c0ad5d5f5bec37c8b67cecbf148ad9120098 -- src; }
grep -c smoothEdges src/experimental/planet/planet.ts
npx vite build 2>&1 | tail -3; node scripts/smoke.mjs --only=feature-planet --backend=webgl; echo "old exits $?"; exit $a
