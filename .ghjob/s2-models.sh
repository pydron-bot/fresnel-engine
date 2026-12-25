set -o pipefail; code=0
export CHECK_RESULTS=/tmp/scratch/res
run(){ s=$(date +%s); echo "=== $*"; if "$@" > /tmp/scratch/last.txt 2>&1; then echo "PASS $* $(( $(date +%s)-s ))s"; tail -n 4 /tmp/scratch/last.txt; else code=1; echo "FAIL $* $(( $(date +%s)-s ))s"; tail -n 40 /tmp/scratch/last.txt; fi; }
run npm run test:studio-models
run npm run test:studio-portability
run npm run test:studio-signals
run npm run test:studio-authoring
run npm run test:studio-touch
rm -f /tmp/scratch/last.txt; exit $code
