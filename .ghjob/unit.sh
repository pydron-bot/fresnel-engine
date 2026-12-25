#!/bin/bash
mkdir -p /tmp/scratch
c=0
npm run -s typecheck > /tmp/scratch/typecheck.log 2>&1 || c=1; echo "typecheck $c"
npm run -s api > /tmp/scratch/api.log 2>&1 || c=1; echo "api $c"; git status --short; git diff --stat; git diff -- '*.json' '*.md' docs scripts/api | head -150
node scripts/codemod-7.0/build-map.mjs > /tmp/scratch/map.log 2>&1 || c=1; echo "map $c"; git status --short
