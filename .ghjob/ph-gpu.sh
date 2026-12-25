#!/bin/bash
R=$PWD; git fetch -q --depth 1 origin 008f780 2>/dev/null || git fetch -q origin main; git worktree add -q --detach /tmp/base 008f780 || exit 1
ln -s "$R/node_modules" /tmp/base/node_modules
(cd /tmp/base && npx vite build --outDir /tmp/base-dist > /tmp/scratch/b1.txt 2>&1) || { tail -20 /tmp/scratch/b1.txt; exit 1; }
npx vite build > /tmp/scratch/b2.txt 2>&1 || exit 1
node /tmp/scratch/rv2twins/writes.mjs $R /tmp/base-dist webgpu city phone
node /tmp/scratch/rv2twins/writes.mjs $R $R/dist-demo webgpu city phone
