npx tsc -p tsconfig.examples.json | tee /tmp/scratch/o.txt | head -80; exit ${PIPESTATUS[0]}
