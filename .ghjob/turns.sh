#!/bin/bash
git fetch -q origin feat/curbside-turns && git checkout -q -f FETCH_HEAD && git log -1 --oneline || exit 3
npm run build:demo > /tmp/scratch/build.txt 2>&1 || { tail -20 /tmp/scratch/build.txt; exit 1; }
rm -f /tmp/scratch/build.txt
npm run test:visual -- --backend=webgl --only=curbside-lowkey,curbside-testlake,curbside-sterling,curbside-northridge,curbside-city --skip=curbside-city-high 2>&1 | grep -E "^(ok|FAIL|every|[0-9]+ failed)"; exit 0
