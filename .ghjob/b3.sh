#!/bin/bash
git fetch -q --depth 200 origin wip/twins 2>/dev/null; git worktree add -q --detach /tmp/base 008f780 || exit 1
ln -s "$PWD/node_modules" /tmp/base/node_modules; cd /tmp/base
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }
npm run test:visual -- --backend=webgpu --only=curbside-northpass,curbside-palmera,curbside-lowkey
