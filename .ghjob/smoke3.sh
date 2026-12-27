set -eo pipefail
S=/tmp/scratch/engine-check
cp $S/some.mjs ./zz-some.mjs
node ./zz-some.mjs index=examples/index.html frame-lab=examples/frame-lab/index.html courtyard=examples/courtyard/index.html from-three=examples/from-three/index.html starter=examples/gpu-starter/index.html planet=examples/features/planet/index.html
code=0
for p in frame-lab courtyard from-three gpu-starter; do timeout 900 node scripts/smoke.mjs --backend=both --only=$p --seconds=6 || code=1; done
exit $code
