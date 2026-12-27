git fetch -q origin main; git worktree add -q /tmp/mainsrc FETCH_HEAD; ln -s $PWD/node_modules /tmp/mainsrc/node_modules
cd /tmp/mainsrc; node /tmp/scratch/streets-check/tier.mjs --label --from=high --way=direct --to=ultra,high,phone,ultra,high,ultra
