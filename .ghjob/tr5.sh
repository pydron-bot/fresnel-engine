#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }
npm run test:curbside:travel -- --size=320x180 --own --share=0.05 --route=northridge,northpass,northridge
