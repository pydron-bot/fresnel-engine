#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }; rc=0
npm run test:curbside:travel -- --size=320x180 --backend=webgl --route=city,lowkey,city --timeout=600 --lose --own --share=0.05 || rc=1
npm run test:curbside:travel -- --size=320x180 --backend=webgl --route=city,lowkey --turnback=0.4 --timeout=600 --own || rc=1
exit $rc
