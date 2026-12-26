cd /tmp/scratch/break-cost; nproc; node -v
node run.mjs $PWD/street.ts phone 60
for i in 1 2 3 4 5 6; do node street.out.mjs phone 60 q; done
for t in high ultra; do node street.out.mjs $t 60; for i in 1 2 3 4 5; do node street.out.mjs $t 60 q; done; done
node --expose-gc street.out.mjs phone 30 q; node --expose-gc street.out.mjs high 30 q
