set -eo pipefail
S=/tmp/scratch/engine-check
npm run build > /tmp/build.txt 2>&1 || { tail -40 /tmp/build.txt; exit 1; }
npm pack --ignore-scripts --pack-destination /tmp > /tmp/pack.txt 2>&1
mkdir -p /tmp/mine
code=0
node $S/follow.mjs "$PWD" "$(ls /tmp/fresnel-engine-*.tgz)" /tmp/mine || code=1
cp $S/look.mjs ./zz-look.mjs
timeout 2400 node ./zz-look.mjs /tmp/mine webgpu || code=1
exit $code
