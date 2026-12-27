set -eo pipefail
S=/tmp/scratch/engine-check
for f in some planet; do cp $S/$f.mjs ./zz-$f.mjs; done
node ./zz-some.mjs planet=examples/features/planet/index.html
code=0
timeout 1000 node ./zz-planet.mjs phone 844 390 || code=1
timeout 1000 node ./zz-planet.mjs phone 390 844 || code=1
timeout 1300 node ./zz-planet.mjs high 1440 900 || code=1
exit $code
