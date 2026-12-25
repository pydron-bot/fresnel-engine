#!/bin/bash
npm run build:demo > /tmp/b.txt 2>&1 || { tail -20 /tmp/b.txt; exit 1; }
sed -i "s/'testlake', 'northpass', 'palmera'\]/'northpass', 'palmera', 'testlake']/" scripts/curbside-studio.mjs; git diff --stat
node scripts/curbside-studio.mjs
