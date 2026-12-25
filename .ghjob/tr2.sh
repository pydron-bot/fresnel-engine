#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }; rc=0
npm run test:curbside:travel -- --size=320x180 --own --save --turnback=0.4 --laps=2 --route=city,lowkey,city || rc=1
npm run test:curbside:travel -- --size=320x180 --own --turnback=0.2,0.7 --route=lowkey,palmera,lowkey || rc=1
exit $rc
