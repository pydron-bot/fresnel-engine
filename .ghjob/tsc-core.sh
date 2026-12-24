npx tsc --noEmit | tee /tmp/scratch/tsc.txt | head -80; exit ${PIPESTATUS[0]}
