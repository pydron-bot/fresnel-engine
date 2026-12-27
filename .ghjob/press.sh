set -eo pipefail
S=/tmp/scratch/engine-check
for f in some press; do cp $S/$f.mjs ./zz-$f.mjs; done
node ./zz-some.mjs frame-lab=examples/frame-lab/index.html courtyard=examples/courtyard/index.html from-three=examples/from-three/index.html starter=examples/gpu-starter/index.html
code=0
FOV=42 timeout 1200 node ./zz-press.mjs webgl || code=1
FOV=42 timeout 1200 node ./zz-press.mjs webgpu || code=1
exit $code
