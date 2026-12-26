set -o pipefail
D=/tmp/scratch/still-shaders
npx vite build --minify false > /tmp/build.out 2>&1 || { tail -30 /tmp/build.out; exit 1; }
node scripts/travel-probe.mjs --route=city,sterling --backend=webgpu --profile=/tmp/prof-%.cpuprofile 2>&1 | cut -c1-500
ls -la /tmp/*.cpuprofile
node $D/prof.mjs /tmp/prof-city-sterling.cpuprofile
