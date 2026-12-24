cd /home/runner/work/fresnel-engine/fresnel-engine
npm run build:curbside > /tmp/scratch/build.log 2>&1 || exit 9
c=0; for b in webgl webgpu; do node scripts/reliability-curbside.mjs --backend=$b --only=thumbs || c=1; done; exit $c
