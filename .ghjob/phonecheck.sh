set -o pipefail
npm run build:curbside > /tmp/n.log 2>&1 || exit 1
code=0
for b in webgpu webgl; do node scripts/reliability-curbside.mjs --backend=$b || code=1; done
exit $code
