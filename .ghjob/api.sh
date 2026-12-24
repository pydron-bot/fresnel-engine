npm run api; git diff scripts/api/api.json > /tmp/scratch/api.diff.txt; wc -l /tmp/scratch/api.diff.txt; echo "@@@API"; cat /tmp/scratch/api.diff.txt; echo "@@@END"
