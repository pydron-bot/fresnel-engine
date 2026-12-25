#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }; rc=0
for p in tethered feature-night-streets feature-hyper-foliage feature-clustered-lighting gpu-starter; do echo "== $p"; npm run -s test:smoke -- --backend=both --only=$p --seconds=6 --viewport=640x360 || rc=1; done
npm run build > /tmp/scratch/lib.log 2>&1 && npm run test:external || rc=1
exit $rc
