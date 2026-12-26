set -eo pipefail
git fetch -q --depth=1 origin e60b7c67f3018937da1d539409be5a8f66610e91
git worktree add -q /tmp/old e60b7c67f3018937da1d539409be5a8f66610e91
ln -s $PWD/node_modules /tmp/old/node_modules
(cd /tmp/old && npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-old --emptyOutDir > /tmp/o.log 2>&1) &
npx vite build --config vite.curbside.config.ts --outDir /tmp/dist-new --emptyOutDir > /tmp/n.log 2>&1
wait
set +e
for d in old new; do echo "=== $d town"; node scripts/curbside-beach.mjs --dir=/tmp/dist-$d --page=/index.html --map=city --town --budget --backend=webgpu; echo "exit $?"; echo "=== $d seafront"; node scripts/curbside-beach.mjs --dir=/tmp/dist-$d --page=/index.html --routes=beach,inland --budget --backend=webgpu; echo "exit $?"; done
