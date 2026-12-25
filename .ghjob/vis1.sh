#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }; rc=0
npm run test:visual -- --backend=webgpu --only=curbside,tether,render-lab --skip=curbside-city-high,curbside-northridge-high || rc=1
exit $rc
