mkdir -p /tmp/pics; export ROADMAP_SHOTS=/tmp/pics LENS_CACHE=/tmp/lc; code=0
sed -E "s#page.screenshot\(\{ path: (.*)\.png\` \}\)#page.screenshot({ path: \1.jpg\`, type: \"jpeg\", quality: 86 })#" scripts/lens-flares.mjs > scripts/lf2.mjs; grep -c jpeg scripts/lf2.mjs
echo '=== city'; timeout 1500 node scripts/lf2.mjs city 2>&1 | cut -c1-600 || code=1
echo '=== city --webgpu'; timeout 1500 node scripts/lf2.mjs city --webgpu 2>&1 | cut -c1-600 || code=1
node /tmp/scratch/rc80/looks/gh/pack.mjs /tmp/pics; exit $code
