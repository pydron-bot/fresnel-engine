set -e
npm run build >/dev/null 2>&1; npm run test:package 2>&1 | tail -15
echo "--- Rapier in dist"; grep -rln dimforge dist || true
echo "--- real imports of it"; grep -rnE "(from|import)\s*\(?\s*['\"]@dimforge" dist --include=*.js --include=*.d.ts | grep -v TypeError | cut -c1-200 || true
