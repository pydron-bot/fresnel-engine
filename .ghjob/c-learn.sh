npm run build > /tmp/scratch/b.log 2>&1 || { tail -20 /tmp/scratch/b.log; exit 9; }
set -o pipefail; npm run test:learning 2>&1 | tail -40; exit ${PIPESTATUS[0]}
