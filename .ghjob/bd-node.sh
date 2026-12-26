cd /tmp/scratch/break-cost; node run.mjs $PWD/street2.ts phone 60 q
for t in phone high; do for i in 1 2 3 4; do node street2.out.mjs $t 60 q; done; for i in 1 2 3 4; do WARM=1 node street2.out.mjs $t 60 q; done; done
node run.mjs $PWD/tilt.ts
