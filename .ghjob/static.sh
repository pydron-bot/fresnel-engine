r=0
npm run typecheck || r=1
npm run -s api || r=1
node scripts/codemod-7.0/build-map.mjs || r=1
git diff --stat; git diff --exit-code -- . ':!.github' ':!.ghjob' >/dev/null || { echo "api or map CHANGED"; git diff -- . ':!.github' | head -80; r=1; }
echo "static done: $r"; exit $r
