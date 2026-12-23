mkdir -p /tmp/scratch/ui; cd /tmp/scratch/ui
cd /home/runner/work/fresnel-engine/fresnel-engine && /home/runner/work/fresnel-engine/fresnel-engine/node_modules/.bin/vite build --config vite.curbside.config.ts > /tmp/scratch/ui/build.log 2>&1; tail -3 /tmp/scratch/ui/build.log; GPU=1 timeout 450 node --import /tmp/scratch/ui/gpu-preload.mjs scripts/curbside-offline.mjs
