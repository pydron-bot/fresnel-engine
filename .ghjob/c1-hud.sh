mkdir -p /tmp/scratch/ui/s4 /tmp/scratch/ui/s4l /tmp/scratch/ui/s4h; cd /tmp/scratch/ui
timeout 500 node run-repo.mjs scripts/curbside-hud.mjs
