node /tmp/scratch/sticks/tapprobe.mjs
c=0; for i in 1 2 3 4; do npm run test:studio-touch 2>&1 | tail -3; [ ${PIPESTATUS[0]} = 0 ] || c=1; done; exit $c
