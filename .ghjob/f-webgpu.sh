set -o pipefail
D=/tmp/scratch/still-shaders
npx vite build > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
node $D/patch.mjs || exit 1
node scripts/shade-probe.mjs --route=lowkey,northridge,northpass --backend=webgpu --own --query=fresneldev=x --hook=$D/hook2.js --shade=/tmp/shade.out 2>&1 | cut -c1-600
code=$?
node $D/read.mjs /tmp/shade.out
node $D/read2.mjs /tmp/shade.out
gzip -9 -c /tmp/shade.out | base64 -w 900 | sed 's/^/@@D /'
exit $code
