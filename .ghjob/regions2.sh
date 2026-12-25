#!/bin/bash
npm run build:demo > /tmp/b.txt 2>&1 || { tail -20 /tmp/b.txt; exit 1; }
sed -i "s/night-regions a').count(), 6/night-regions a').count(), 7/" scripts/curbside-regions.mjs; git diff --stat
REGIONS=northridge,sterling npm run test:curbside:regions
