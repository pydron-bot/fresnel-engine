set -x
npm run test:curbside:boards; a=$?
npm run test:curbside:screens; b=$?
echo "=== the base's boards, expected to fail"
git show fe3b1c81:examples/curbside-city/island/islandBuildings.ts > examples/curbside-city/island/islandBuildings.ts
node scripts/curbside-boards/run.mjs --backend=webgpu --towns=lowkey,northridge,northpass,testlake
echo "boards $a screens $b"; exit $((a+b))
