#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }; rc=0
for p in tether-arena render-lab feature-water; do echo "== $p"; npm run -s test:smoke -- --backend=both --only=$p --seconds=10 --viewport=640x360 || rc=1; done
exit $rc
