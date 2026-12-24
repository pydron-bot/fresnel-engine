npx tsc --noEmit > /tmp/scratch/t1.txt 2>&1 & npx tsc -p tsconfig.examples.json > /tmp/scratch/t2.txt 2>&1 & npx tsc -p tools/editor > /tmp/scratch/t3.txt 2>&1 & wait
head -60 /tmp/scratch/t?.txt; [ ! -s /tmp/scratch/t1.txt ] && [ ! -s /tmp/scratch/t2.txt ] && [ ! -s /tmp/scratch/t3.txt ]
