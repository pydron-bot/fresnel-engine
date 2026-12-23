mkdir -p /tmp/scratch/ui/s4 /tmp/scratch/ui/s4l /tmp/scratch/ui/s4h; cd /tmp/scratch/ui
cd /home/runner/work/fresnel-engine/fresnel-engine && /home/runner/work/fresnel-engine/fresnel-engine/node_modules/.bin/vite build --config vite.curbside.config.ts > /tmp/scratch/ui/build.log 2>&1; tail -3 /tmp/scratch/ui/build.log; timeout 400 node scripts/curbside-driving.mjs
