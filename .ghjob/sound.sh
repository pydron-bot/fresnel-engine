cd /tmp/scratch/ui
for i in 1 2 3; do timeout 400 node run-repo.mjs scripts/curbside-sound.mjs --webgl && exit 0; echo "try $i failed"; done; exit 1
