set -e
git fetch -q --depth=1 origin 9c26c2ac03bcddfd28b980be26dd311f5621910d
git worktree add -q /tmp/old 9c26c2ac03bcddfd28b980be26dd311f5621910d
ln -s $PWD/node_modules /tmp/old/node_modules
(cd /tmp/old && npx vite build --outDir /tmp/dist-old --emptyOutDir > /tmp/o.log 2>&1) &
npx vite build --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1
wait
node /tmp/scratch/rc70/beam.mjs /tmp/dist-old /tmp/dist-new sterling,northridge
