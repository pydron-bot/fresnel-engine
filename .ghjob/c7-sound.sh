mkdir -p /tmp/scratch/ui/s4 /tmp/scratch/ui/s4l /tmp/scratch/ui/s4h; cd /tmp/scratch/ui
timeout 400 node run-repo.mjs scripts/curbside-sound.mjs --webgl
