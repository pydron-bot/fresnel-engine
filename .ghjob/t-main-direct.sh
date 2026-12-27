git fetch -q origin main; git worktree add -q /tmp/mainsrc FETCH_HEAD; ln -s $PWD/node_modules /tmp/mainsrc/node_modules
cd /tmp/mainsrc; git log --oneline -1; node /tmp/scratch/streets-check/tier.mjs --way=direct --to=high,phone,ultra
