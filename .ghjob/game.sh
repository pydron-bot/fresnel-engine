npm run -s build:curbside > /tmp/scratch/build.log 2>&1 || { tail -30 /tmp/scratch/build.log; exit 1; }
node scripts/reliability-curbside.mjs --backend=webgl --only=thumbs,report
