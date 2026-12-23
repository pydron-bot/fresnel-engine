mkdir -p /tmp/scratch/ui/s4 /tmp/scratch/ui/s4l /tmp/scratch/ui/s4h; cd /tmp/scratch/ui
cd /home/runner/work/fresnel-engine/fresnel-engine && timeout 400 node scripts/curbside-screens.mjs --shots /tmp/scratch/ui/s4 --cache /tmp/scratch/ui/vc2
