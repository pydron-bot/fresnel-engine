mkdir -p /tmp/pics; export ROADMAP_SHOTS=/tmp/pics LENS_CACHE=/tmp/lc; code=0
sed -E "s#page.screenshot\(\{ path: (.*)\.png\` \}\)#page.screenshot({ path: \1.jpg\`, type: \"jpeg\", quality: 86 })#" scripts/lens-flares.mjs > scripts/lf2.mjs; grep -c jpeg scripts/lf2.mjs
echo '=== palmera'; timeout 1500 node scripts/lf2.mjs palmera 2>&1 | cut -c1-600 || code=1
echo '=== palmera --webgpu'; timeout 1500 node scripts/lf2.mjs palmera --webgpu 2>&1 | cut -c1-600 || code=1
echo '=== palmera --tier=high'; timeout 1500 node scripts/lf2.mjs palmera --tier=high 2>&1 | cut -c1-600 || code=1
echo '=== city --tier=high --only=sun,sun-half,sun-hidden,oncoming,oncoming-rain'; timeout 1500 node scripts/lf2.mjs city --tier=high --only=sun,sun-half,sun-hidden,oncoming,oncoming-rain 2>&1 | cut -c1-600 || code=1
node /tmp/scratch/rc80/looks/gh/pack.mjs /tmp/pics; exit $code
