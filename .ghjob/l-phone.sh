set -eo pipefail
git fetch -q --depth=1 origin e60b7c67f3018937da1d539409be5a8f66610e91
git worktree add -q /tmp/old e60b7c67f3018937da1d539409be5a8f66610e91
ln -s $PWD/node_modules /tmp/old/node_modules
(cd /tmp/old && npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-old --emptyOutDir > /tmp/o.log 2>&1) &
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1
wait
node /tmp/scratch/break-curbside/load.mjs /tmp/dist-old /tmp/dist-new webgpu phone 4 4
