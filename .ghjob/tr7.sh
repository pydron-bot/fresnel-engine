#!/bin/bash
npx vite build > /tmp/scratch/build.log 2>&1 || { tail -20 /tmp/scratch/build.log; exit 1; }
npm run test:curbside:travel -- --size=320x180 --own --save --menu --route=city,lowkey,city
npm run build > /tmp/scratch/lib.log 2>&1 && npm run test:external
