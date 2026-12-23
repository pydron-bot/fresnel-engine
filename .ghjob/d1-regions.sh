mkdir -p /tmp/scratch/ui; cd /tmp/scratch/ui
timeout 540 node run-repo.mjs scripts/curbside-regions.mjs --webgl
