set -o pipefail; code=0
export CHECK_RESULTS=/tmp/scratch/res
run(){ s=$(date +%s); echo "=== $*"; if "$@" > /tmp/scratch/last.txt 2>&1; then echo "PASS $* $(( $(date +%s)-s ))s"; tail -n 4 /tmp/scratch/last.txt; else code=1; echo "FAIL $* $(( $(date +%s)-s ))s"; tail -n 40 /tmp/scratch/last.txt; fi; }
run npm run typecheck
run npm run -s api
run node scripts/codemod-7.0/build-map.mjs
run git diff --stat --exit-code -- docs scripts src package.json
run npm run build:site
run npm run test:studio:home
run npm run test:studio-music -- --showcase
run npm run test:curbside:studio
rm -f /tmp/scratch/last.txt; exit $code
