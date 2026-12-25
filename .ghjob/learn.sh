set -e
T() { local s=$(date +%s); "$@"; echo "== $* took $(( $(date +%s)-s )) s"; }
T npm run build >/dev/null
T npm run build:learn | tail -4
ls -l dist-demo/learn; du -sb dist-demo/learn; for f in dist-demo/learn/*.json; do echo $f $(gzip -c $f | wc -c); done
T node scripts/learning/check.mjs
T node scripts/learning/tutorial.mjs
T node scripts/learning/recipes.mjs
T node scripts/learning/smoke.mjs
