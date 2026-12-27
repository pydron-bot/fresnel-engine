set -eo pipefail
S=/tmp/scratch/engine-check
for f in some planet; do cp $S/$f.mjs ./zz-$f.mjs; done
node ./zz-some.mjs planet=examples/features/planet/index.html
timeout 2400 node ./zz-planet.mjs ultra 1440 900
